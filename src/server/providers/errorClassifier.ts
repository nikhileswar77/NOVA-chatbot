import type { ClassifiedError, ErrorCategory } from './types.ts';

/**
 * Parse HTTP Retry-After header (seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(headerValue: string | null | undefined, now = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(30 * 60 * 1000, Math.round(seconds * 1000));
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const diff = parsedDate - now;
    if (diff > 0) {
      return Math.min(30 * 60 * 1000, diff);
    }
  }
  return null;
}

/**
 * Classify errors from Gemini, Groq, OpenRouter, or network fetch into
 * strict categories so auth/bad-request errors never trigger blind fallbacks
 * while quota/rate-limit/outage errors route smoothly.
 */
export function classifyProviderError(
  err: unknown,
  providerLabel: string,
  secretEnvName: string,
  retryAfterHeader?: string | null
): ClassifiedError {
  const errObj = err as {
    status?: number;
    statusCode?: number;
    name?: string;
    message?: string;
    retryAfter?: string | number | null;
    retryAfterMs?: number | null;
    code?: string;
  } | null;

  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMessage.toLowerCase();
  const statusFromErr =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
        ? errObj.statusCode
        : 0;

  const explicitRetryAfterMs =
    typeof errObj?.retryAfterMs === 'number' && Number.isFinite(errObj.retryAfterMs)
      ? errObj.retryAfterMs
      : typeof errObj?.retryAfter === 'number' && Number.isFinite(errObj.retryAfter)
        ? errObj.retryAfter * 1000
        : parseRetryAfterMs(
            retryAfterHeader ?? (typeof errObj?.retryAfter === 'string' ? errObj.retryAfter : null)
          );

  const build = (
    category: ErrorCategory,
    statusCode: number,
    code: string,
    message: string,
    retryable: boolean,
    shouldFallback: boolean,
    retryAfterMs: number | null = explicitRetryAfterMs
  ): ClassifiedError => ({
    category,
    statusCode,
    code,
    message,
    retryable,
    shouldFallback,
    retryAfterMs,
  });

  // 1. Timeout / Abort from internal deadline
  if (
    errObj?.name === 'AbortError' ||
    errObj?.name === 'TimeoutError' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return build(
      'timeout',
      504,
      'REQUEST_TIMEOUT',
      `${providerLabel} timed out while responding.`,
      true,
      true
    );
  }

  // 2. Authentication / Permission (HTTP 401 / 403) — DO NOT hammer or blind-retry
  if (
    statusFromErr === 401 ||
    statusFromErr === 403 ||
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    lower.includes('invalid api key') ||
    lower.includes('api key not valid') ||
    lower.includes('incorrect api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized')
  ) {
    return build(
      'auth_error',
      statusFromErr === 403 ? 403 : 401,
      'API_KEY_INVALID',
      `${providerLabel} authentication failed. Verify ${secretEnvName} in AI Studio Settings > Secrets.`,
      false,
      false
    );
  }

  // 3. Invalid request / configuration (HTTP 400) — DO NOT switch providers blindly
  if (
    statusFromErr === 400 ||
    lower.includes('invalid_argument') ||
    lower.includes('invalid request') ||
    lower.includes('bad request')
  ) {
    return build(
      'invalid_request',
      400,
      'INVALID_REQUEST',
      `${providerLabel} rejected the request configuration: ${rawMessage.slice(0, 180)}`,
      false,
      false
    );
  }

  // 4. Model not found (HTTP 404) — fallback to next provider cleanly
  if (statusFromErr === 404 || rawMessage.includes('NOT_FOUND')) {
    return build(
      'model_not_found',
      404,
      'MODEL_NOT_FOUND',
      `${providerLabel} model is unavailable or not found for this account.`,
      false,
      true
    );
  }

  // 5. Daily Quota Exhausted vs temporary Rate Limit (HTTP 429)
  const isDailyQuota =
    lower.includes('per day') ||
    lower.includes('daily') ||
    lower.includes('requests per day') ||
    lower.includes('tokens per day') ||
    lower.includes('rpd') ||
    lower.includes('tpd') ||
    lower.includes('quota exceeded') ||
    lower.includes('quota_exhausted') ||
    lower.includes('insufficient credits') ||
    lower.includes('exceeded your current quota');

  if (isDailyQuota) {
    return build(
      'daily_quota_exhausted',
      429,
      'QUOTA_EXHAUSTED',
      `${providerLabel} daily quota or credit limit is exhausted.`,
      false,
      true,
      explicitRetryAfterMs
    );
  }

  if (
    statusFromErr === 429 ||
    rawMessage.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return build(
      'rate_limit',
      429,
      'RATE_LIMITED',
      `${providerLabel} is temporarily rate-limited. Cooling down briefly before retrying.`,
      true,
      true,
      explicitRetryAfterMs ?? 30_000
    );
  }

  // 6. Upstream server / capacity errors (HTTP 500, 502, 503, 504)
  if (
    statusFromErr === 500 ||
    statusFromErr === 502 ||
    statusFromErr === 503 ||
    statusFromErr === 504 ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable') ||
    lower.includes('bad gateway') ||
    lower.includes('internal server error')
  ) {
    return build(
      'server_error',
      statusFromErr || 503,
      'UPSTREAM_UNAVAILABLE',
      `${providerLabel} is temporarily unavailable (HTTP ${statusFromErr || 503}).`,
      true,
      true
    );
  }

  // 7. Network connectivity errors
  if (
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('network')
  ) {
    return build(
      'network_error',
      503,
      'NETWORK_ERROR',
      `Unable to reach ${providerLabel} due to a network issue.`,
      true,
      true
    );
  }

  // 8. Empty response
  if (lower.includes('empty response')) {
    return build(
      'empty_response',
      502,
      'EMPTY_RESPONSE',
      `${providerLabel} returned an empty response.`,
      true,
      true
    );
  }

  return build(
    'unknown',
    statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    'UPSTREAM_ERROR',
    rawMessage.slice(0, 220) || `${providerLabel} encountered an unexpected error.`,
    false,
    false
  );
}

/**
 * Exponential backoff delay for short retryable blips (never infinite).
 */
export function computeBackoffMs(attempt: number, baseMs = 350, capMs = 2000): number {
  return Math.min(capMs, Math.round(baseMs * Math.pow(2, Math.max(0, attempt))));
}

/**
 * Next UTC midnight timestamp for daily quota reset estimates.
 */
export function getNextUtcMidnightMs(now = Date.now()): number {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime();
}
