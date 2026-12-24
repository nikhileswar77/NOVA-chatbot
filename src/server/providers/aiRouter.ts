import crypto from 'node:crypto';
import { classifyProviderError, computeBackoffMs } from './errorClassifier.ts';
import { PROVIDER_DEFINITIONS, ProviderHealthStore } from './healthStore.ts';
import type {
  ClassifiedError,
  FallbackTrailEntry,
  ProviderAdapter,
  ProviderHealthSnapshot,
  ProviderId,
  ProviderRequestPayload,
  ProviderRoutingPreference,
  RouterConnectionStatus,
  RoutingDiagnosticsSummary,
} from './types.ts';

export const PROVIDER_PRIORITY_ORDER: ProviderId[] = ['gemini', 'groq', 'openrouter'];
const DEDUP_WINDOW_MS = 2000;

export interface RouterMetaEvent {
  provider: ProviderId;
  providerName: string;
  model: string;
  configuredModel: string;
  modelSource: 'api_response' | 'configured';
  fallbackUsed: boolean;
  attemptedProviders: ProviderId[];
  fallbackReason?: string;
  responseTimeMs: number;
  connectionStatus: 'connected';
  fallbackTrail: FallbackTrailEntry[];
}

export interface RouterFailure {
  code: string;
  statusCode: number;
  message: string;
  attemptedProviders: ProviderId[];
  errors: Array<{ provider: ProviderId; category: string; message: string }>;
}

export interface RouterCallbacks {
  onMeta: (meta: RouterMetaEvent) => void;
  onDelta: (text: string) => void;
  onStatus?: (status: 'connecting' | 'thinking' | 'responding', provider?: ProviderId, providerName?: string) => void;
}

export class AiRouter {
  private readonly adapters = new Map<ProviderId, ProviderAdapter>();
  readonly health: ProviderHealthStore;
  private readonly recentFingerprints = new Map<string, number>();

  constructor(
    adapters: ProviderAdapter[],
    healthStore = new ProviderHealthStore()
  ) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.id, adapter);
    }
    this.health = healthStore;
  }

  getSnapshots(now = Date.now()): ProviderHealthSnapshot[] {
    return PROVIDER_PRIORITY_ORDER.map((id) => {
      const adapter = this.adapters.get(id);
      const configured = adapter ? adapter.isConfigured() : false;
      const model = adapter ? adapter.getModel() : PROVIDER_DEFINITIONS[id].defaultModel;
      return this.health.getSnapshot(id, configured, model, now);
    });
  }

  getDiagnostics(now = Date.now()): RoutingDiagnosticsSummary {
    const snapshots = this.getSnapshots(now);
    const last = this.health.getLastActiveMeta();
    const activeProviderId = last.activeProviderId;
    const activeSnap = activeProviderId
      ? snapshots.find((s) => s.id === activeProviderId) ?? null
      : null;

    let connectionStatus: RouterConnectionStatus = 'idle';
    const anyConfigured = snapshots.some((s) => s.configured);
    const anyReady = snapshots.some((s) => s.status === 'ready');

    if (!anyConfigured) {
      connectionStatus = 'unavailable';
    } else if (last.lastRequestSucceeded === true && activeSnap?.status === 'ready') {
      connectionStatus = 'connected';
    } else if (anyReady) {
      connectionStatus = last.lastRequestSucceeded === false ? 'degraded' : 'idle';
    } else {
      connectionStatus = 'unavailable';
    }

    return {
      activeProviderId,
      activeProviderName: activeProviderId ? PROVIDER_DEFINITIONS[activeProviderId].displayName : null,
      activeModel: last.activeModel,
      activeModelSource: last.activeModelSource,
      connectionStatus,
      lastResponseTimeMs: last.lastResponseTimeMs,
      lastRequestAt: last.lastRequestAt,
      fallbackHistory: this.health.getFallbackHistory(),
    };
  }

  private computeFingerprint(
    req: ProviderRequestPayload,
    preference: ProviderRoutingPreference
  ): string {
    const last = req.messages[req.messages.length - 1];
    const basis = JSON.stringify({
      pref: preference,
      len: req.messages.length,
      role: last?.role ?? '',
      text: (last?.content ?? '').trim().slice(0, 600),
      atts: last?.attachments?.length ?? 0,
    });
    return crypto.createHash('sha256').update(basis).digest('hex');
  }

  private checkDuplicate(fingerprint: string, now = Date.now()): boolean {
    // Prune expired entries
    for (const [key, ts] of this.recentFingerprints.entries()) {
      if (now - ts > DEDUP_WINDOW_MS) {
        this.recentFingerprints.delete(key);
      }
    }
    const prev = this.recentFingerprints.get(fingerprint);
    if (prev && now - prev < DEDUP_WINDOW_MS) {
      return true;
    }
    this.recentFingerprints.set(fingerprint, now);
    return false;
  }

  private buildCandidateOrder(
    preference: ProviderRoutingPreference,
    now = Date.now()
  ): {
    candidates: ProviderId[];
    skipped: Array<{ provider: ProviderId; category: string; message: string }>;
  } {
    const order: ProviderId[] =
      preference === 'auto' ? PROVIDER_PRIORITY_ORDER : [preference];
    const candidates: ProviderId[] = [];
    const skipped: Array<{ provider: ProviderId; category: string; message: string }> = [];

    for (const id of order) {
      const adapter = this.adapters.get(id);
      const def = PROVIDER_DEFINITIONS[id];
      if (!adapter || !adapter.isConfigured()) {
        skipped.push({
          provider: id,
          category: 'not_configured',
          message: `${def.displayName} is not configured (${def.secretEnvName} is missing).`,
        });
        continue;
      }

      const status = this.health.getStatus(id, true, now);
      if (preference === 'auto') {
        if (status === 'auth_error') {
          skipped.push({
            provider: id,
            category: 'auth_error',
            message: `${def.displayName} skipped due to authentication failure. Check ${def.secretEnvName}.`,
          });
          continue;
        }
        if (status === 'cooldown') {
          skipped.push({
            provider: id,
            category: 'cooldown',
            message: `${def.displayName} is cooling down after a recent rate limit or outage.`,
          });
          continue;
        }
        if (status === 'quota_exhausted') {
          skipped.push({
            provider: id,
            category: 'daily_quota_exhausted',
            message: `${def.displayName} daily quota is exhausted.`,
          });
          continue;
        }
        if (status === 'limit_reached') {
          skipped.push({
            provider: id,
            category: 'limit_reached',
            message: `${def.displayName} reached its configured daily usage limit.`,
          });
          continue;
        }
      }

      candidates.push(id);
    }

    return { candidates, skipped };
  }

  async routeStream(
    req: ProviderRequestPayload,
    preference: ProviderRoutingPreference,
    callbacks: RouterCallbacks,
    options?: { skipDedup?: boolean; maxInlineDelayMs?: number }
  ): Promise<{ ok: true; meta: RouterMetaEvent } | { ok: false; failure: RouterFailure }> {
    if (!options?.skipDedup) {
      const fp = this.computeFingerprint(req, preference);
      if (this.checkDuplicate(fp)) {
        return {
          ok: false,
          failure: {
            code: 'DUPLICATE_REQUEST',
            statusCode: 429,
            message:
              'An identical request is already being processed. Please wait a moment before sending again.',
            attemptedProviders: [],
            errors: [],
          },
        };
      }
    }

    const { candidates, skipped } = this.buildCandidateOrder(preference);
    const errors: Array<{ provider: ProviderId; category: string; message: string }> = [
      ...skipped,
    ];
    const fallbackTrail: FallbackTrailEntry[] = skipped.map((s) => ({
      provider: s.provider,
      providerName: PROVIDER_DEFINITIONS[s.provider].displayName,
      outcome: 'skipped',
      category: s.category,
      reason: s.message,
    }));
    const attempted: ProviderId[] = [];
    const requestStartMs = Date.now();
    let firstFailureReason: string | undefined;
    let firstFailedProvider: ProviderId | null = skipped[0]?.provider ?? null;

    if (candidates.length === 0) {
      const configuredCount = PROVIDER_PRIORITY_ORDER.filter((id) =>
        this.adapters.get(id)?.isConfigured()
      ).length;
      const missingSecrets = PROVIDER_PRIORITY_ORDER.filter(
        (id) => !this.adapters.get(id)?.isConfigured()
      ).map((id) => PROVIDER_DEFINITIONS[id].secretEnvName);

      if (configuredCount === 0) {
        return {
          ok: false,
          failure: {
            code: 'MISSING_API_KEYS',
            statusCode: 503,
            message: `No AI providers are configured. Add at least one secret (${missingSecrets.join(', ')}) in AI Studio Settings > Secrets.`,
            attemptedProviders: [],
            errors,
          },
        };
      }

      const authOnly = skipped.every((s) => s.category === 'auth_error' || s.category === 'not_configured');
      return {
        ok: false,
        failure: {
          code: authOnly ? 'AUTH_ERROR' : 'ALL_PROVIDERS_UNAVAILABLE',
          statusCode: authOnly ? 401 : 503,
          message: authOnly
            ? `Authentication failed for all configured providers. ${skipped.map((s) => s.message).join(' ')}`
            : `All configured AI providers are currently unavailable or cooling down. ${skipped.map((s) => s.message).join(' ')}`,
          attemptedProviders: [],
          errors,
        },
      };
    }

    for (let idx = 0; idx < candidates.length; idx++) {
      const id = candidates[idx];
      const adapter = this.adapters.get(id)!;
      const def = PROVIDER_DEFINITIONS[id];
      const configuredModel = adapter.getModel();
      const limits = this.health.getLimits(id);
      const effectiveMaxTokens = Math.min(req.maxOutputTokens, limits.maxOutputTokens);
      const isFallback = idx > 0 || (preference === 'auto' && id !== 'gemini');
      attempted.push(id);

      let emittedChars = 0;
      const trackedDelta = (text: string) => {
        if (emittedChars === 0) {
          callbacks.onStatus?.('responding', id, def.displayName);
        }
        emittedChars += text.length;
        callbacks.onDelta(text);
      };

      // Brief backoff spacing only when failing over from a previous provider
      if (idx > 0 && (options?.maxInlineDelayMs ?? 120) > 0) {
        const delay = Math.min(options?.maxInlineDelayMs ?? 120, computeBackoffMs(idx - 1, 80, 300));
        await new Promise((r) => setTimeout(r, delay));
      }

      callbacks.onStatus?.('connecting', id, def.displayName);
      const attemptStartMs = Date.now();

      try {
        const result = await adapter.streamChat(
          { ...req, maxOutputTokens: effectiveMaxTokens },
          trackedDelta,
          (st) => callbacks.onStatus?.(st, id, def.displayName)
        );
        const attemptDurationMs = Math.max(1, Date.now() - attemptStartMs);
        const totalDurationMs = Math.max(1, Date.now() - requestStartMs);
        const apiReturnedModel =
          typeof result.modelUsed === 'string' && result.modelUsed.trim().length > 0
            ? result.modelUsed.trim()
            : null;
        const modelUsed = apiReturnedModel ?? configuredModel;
        const modelSource: 'api_response' | 'configured' = apiReturnedModel
          ? 'api_response'
          : 'configured';

        this.health.recordSuccess(id, result.usage, isFallback, Date.now(), {
          modelUsed,
          modelSource,
          responseTimeMs: attemptDurationMs,
        });

        fallbackTrail.push({
          provider: id,
          providerName: def.displayName,
          outcome: 'succeeded',
          responseTimeMs: attemptDurationMs,
        });

        const fallbackReason = isFallback
          ? firstFailureReason ??
            skipped[0]?.message ??
            `${def.displayName} served this request while higher-priority providers were unavailable.`
          : undefined;

        if (isFallback && fallbackReason) {
          const fromId = firstFailedProvider;
          this.health.recordFallbackEvent({
            timestamp: Date.now(),
            fromProvider: fromId,
            fromProviderName: fromId ? PROVIDER_DEFINITIONS[fromId].displayName : 'Primary',
            toProvider: id,
            toProviderName: def.displayName,
            model: modelUsed,
            category: errors[0]?.category ?? 'fallback',
            reason: fallbackReason,
            responseTimeMs: attemptDurationMs,
            succeeded: true,
          });
        }

        const meta: RouterMetaEvent = {
          provider: id,
          providerName: def.displayName,
          model: modelUsed,
          configuredModel,
          modelSource,
          fallbackUsed: isFallback,
          attemptedProviders: [...attempted],
          fallbackReason,
          responseTimeMs: totalDurationMs,
          connectionStatus: 'connected',
          fallbackTrail,
        };
        callbacks.onMeta(meta);
        return { ok: true, meta };
      } catch (err) {
        const attemptDurationMs = Math.max(1, Date.now() - attemptStartMs);
        if (req.signal?.aborted) {
          return {
            ok: false,
            failure: {
              code: 'ABORTED',
              statusCode: 499,
              message: 'Generation stopped.',
              attemptedProviders: attempted,
              errors,
            },
          };
        }

        const classified: ClassifiedError = classifyProviderError(
          err,
          def.displayName,
          def.secretEnvName
        );
        this.health.recordFailure(id, classified, Date.now(), attemptDurationMs);
        errors.push({
          provider: id,
          category: classified.category,
          message: classified.message,
        });
        fallbackTrail.push({
          provider: id,
          providerName: def.displayName,
          outcome: 'failed',
          category: classified.category,
          reason: classified.message,
          responseTimeMs: attemptDurationMs,
        });

        // If partial output already streamed to the user, do not splice a second provider mid-answer
        if (emittedChars > 0) {
          return {
            ok: false,
            failure: {
              code: classified.code,
              statusCode: classified.statusCode,
              message: classified.message,
              attemptedProviders: attempted,
              errors,
            },
          };
        }

        // Do NOT switch providers for invalid requests or auth errors
        if (!classified.shouldFallback || preference !== 'auto') {
          this.health.recordFallbackEvent({
            timestamp: Date.now(),
            fromProvider: id,
            fromProviderName: def.displayName,
            toProvider: null,
            toProviderName: 'None',
            model: configuredModel,
            category: classified.category,
            reason: classified.message,
            responseTimeMs: attemptDurationMs,
            succeeded: false,
          });
          return {
            ok: false,
            failure: {
              code: classified.code,
              statusCode: classified.statusCode,
              message: classified.message,
              attemptedProviders: attempted,
              errors,
            },
          };
        }

        if (!firstFailureReason) {
          firstFailureReason = classified.message;
          firstFailedProvider = id;
        }
        // Continue single-pass loop to next compatible provider (never retry same provider)
      }
    }

    this.health.recordFallbackEvent({
      timestamp: Date.now(),
      fromProvider: firstFailedProvider ?? attempted[0] ?? null,
      fromProviderName: firstFailedProvider
        ? PROVIDER_DEFINITIONS[firstFailedProvider].displayName
        : 'All providers',
      toProvider: null,
      toProviderName: 'Unavailable',
      model: null,
      category: 'all_providers_unavailable',
      reason: errors.map((e) => e.message).join(' '),
      responseTimeMs: Math.max(1, Date.now() - requestStartMs),
      succeeded: false,
    });

    return {
      ok: false,
      failure: {
        code: 'ALL_PROVIDERS_UNAVAILABLE',
        statusCode: 503,
        message: `All configured AI providers are currently unavailable. ${errors
          .map((e) => e.message)
          .join(' ')}`,
        attemptedProviders: attempted,
        errors,
      },
    };
  }
}
