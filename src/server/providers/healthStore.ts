import { getNextUtcMidnightMs } from './errorClassifier.ts';
import type {
  ClassifiedError,
  ErrorCategory,
  FallbackHistoryEntry,
  ProviderDefinition,
  ProviderHealthSnapshot,
  ProviderHealthStatus,
  ProviderId,
  ProviderTokenUsage,
  ProviderUsageLimits,
} from './types.ts';

export const PROVIDER_DEFINITIONS: Record<ProviderId, ProviderDefinition> = {
  gemini: {
    id: 'gemini',
    displayName: 'Google Gemini',
    secretEnvName: 'GEMINI_API_KEY',
    setupHint: 'Configure GEMINI_API_KEY in AI Studio Settings > Secrets.',
    defaultModel: 'gemini-helium',
    priority: 1,
    capabilities: {
      text: true,
      streaming: true,
      vision: true,
      documents: true,
      stt: false,
      tts: true,
      realtimeAudio: true,
    },
  },
  groq: {
    id: 'groq',
    displayName: 'Groq',
    secretEnvName: 'GROQ_API_KEY',
    setupHint:
      'Create a free API key at console.groq.com/keys and add GROQ_API_KEY in AI Studio Settings > Secrets.',
    defaultModel: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    sttModel: 'whisper-large-v3-turbo',
    priority: 2,
    capabilities: {
      text: true,
      streaming: true,
      vision: false,
      documents: false,
      stt: true,
      tts: false,
      realtimeAudio: false,
    },
  },
  openrouter: {
    id: 'openrouter',
    displayName: 'OpenRouter',
    secretEnvName: 'OPENROUTER_API_KEY',
    setupHint:
      'Create a free API key at openrouter.ai/keys and add OPENROUTER_API_KEY in AI Studio Settings > Secrets.',
    defaultModel: process.env.OPENROUTER_MODEL?.trim() || 'openrouter/free',
    priority: 3,
    isFreeTierRouter: true,
    capabilities: {
      text: true,
      streaming: true,
      vision: true,
      documents: false,
      stt: false,
      tts: false,
      realtimeAudio: false,
    },
  },
};

export const DEFAULT_USAGE_LIMITS: Record<ProviderId, ProviderUsageLimits> = {
  gemini: {
    dailyRequestLimit: 500,
    maxOutputTokens: 4096,
    dailyTokenLimit: null,
  },
  groq: {
    dailyRequestLimit: 300,
    maxOutputTokens: 2048,
    dailyTokenLimit: null,
  },
  openrouter: {
    dailyRequestLimit: 100,
    maxOutputTokens: 2048,
    dailyTokenLimit: null,
  },
};

const MAX_FALLBACK_HISTORY = 20;

interface InternalProviderState {
  lastSuccessAt: number | null;
  lastModelUsed: string | null;
  lastResponseTimeMs: number | null;
  responseTimeCount: number;
  responseTimeSumMs: number;
  lastError: string | null;
  lastErrorCategory: ErrorCategory | null;
  cooldownUntil: number | null;
  dailyQuotaResetAt: number | null;
  authErrorLocked: boolean;
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  fallbackServedCount: number;
  requestsToday: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  usageDayKey: string;
  limits: ProviderUsageLimits;
}

function getUtcDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class ProviderHealthStore {
  private readonly state = new Map<ProviderId, InternalProviderState>();
  private fallbackHistory: FallbackHistoryEntry[] = [];
  private lastActiveProviderId: ProviderId | null = null;
  private lastActiveModel: string | null = null;
  private lastActiveModelSource: 'api_response' | 'configured' | null = null;
  private lastRequestResponseTimeMs: number | null = null;
  private lastRequestAt: number | null = null;
  private lastRequestSucceeded: boolean | null = null;

  constructor(initialLimits?: Partial<Record<ProviderId, Partial<ProviderUsageLimits>>>) {
    for (const id of Object.keys(PROVIDER_DEFINITIONS) as ProviderId[]) {
      const defLimits = DEFAULT_USAGE_LIMITS[id];
      const override = initialLimits?.[id];
      this.state.set(id, {
        lastSuccessAt: null,
        lastModelUsed: null,
        lastResponseTimeMs: null,
        responseTimeCount: 0,
        responseTimeSumMs: 0,
        lastError: null,
        lastErrorCategory: null,
        cooldownUntil: null,
        dailyQuotaResetAt: null,
        authErrorLocked: false,
        consecutiveFailures: 0,
        successCount: 0,
        failureCount: 0,
        fallbackServedCount: 0,
        requestsToday: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        usageDayKey: getUtcDayKey(),
        limits: {
          dailyRequestLimit: override?.dailyRequestLimit ?? defLimits.dailyRequestLimit,
          maxOutputTokens: override?.maxOutputTokens ?? defLimits.maxOutputTokens,
          dailyTokenLimit:
            override?.dailyTokenLimit !== undefined
              ? override.dailyTokenLimit
              : defLimits.dailyTokenLimit,
        },
      });
    }
  }

  private rollDayIfNeeded(entry: InternalProviderState, now: number): void {
    const today = getUtcDayKey(now);
    if (entry.usageDayKey !== today) {
      entry.usageDayKey = today;
      entry.requestsToday = 0;
      entry.promptTokens = 0;
      entry.completionTokens = 0;
      entry.totalTokens = 0;
      if (entry.dailyQuotaResetAt && now >= entry.dailyQuotaResetAt) {
        entry.dailyQuotaResetAt = null;
      }
    }
    if (entry.cooldownUntil && now >= entry.cooldownUntil) {
      entry.cooldownUntil = null;
    }
    if (entry.dailyQuotaResetAt && now >= entry.dailyQuotaResetAt) {
      entry.dailyQuotaResetAt = null;
    }
  }

  getLimits(id: ProviderId): ProviderUsageLimits {
    const entry = this.state.get(id)!;
    return { ...entry.limits };
  }

  updateLimits(id: ProviderId, patch: Partial<ProviderUsageLimits>): ProviderUsageLimits {
    const entry = this.state.get(id)!;
    if (typeof patch.dailyRequestLimit === 'number' && Number.isFinite(patch.dailyRequestLimit)) {
      entry.limits.dailyRequestLimit = Math.min(10000, Math.max(1, Math.round(patch.dailyRequestLimit)));
    }
    if (typeof patch.maxOutputTokens === 'number' && Number.isFinite(patch.maxOutputTokens)) {
      entry.limits.maxOutputTokens = Math.min(8192, Math.max(128, Math.round(patch.maxOutputTokens)));
    }
    if (patch.dailyTokenLimit === null) {
      entry.limits.dailyTokenLimit = null;
    } else if (
      typeof patch.dailyTokenLimit === 'number' &&
      Number.isFinite(patch.dailyTokenLimit)
    ) {
      entry.limits.dailyTokenLimit = Math.min(10_000_000, Math.max(1000, Math.round(patch.dailyTokenLimit)));
    }
    return { ...entry.limits };
  }

  resetProviderHealth(id: ProviderId): void {
    const entry = this.state.get(id)!;
    entry.cooldownUntil = null;
    entry.dailyQuotaResetAt = null;
    entry.authErrorLocked = false;
    entry.consecutiveFailures = 0;
    entry.lastError = null;
    entry.lastErrorCategory = null;
  }

  recordSuccess(
    id: ProviderId,
    usage?: ProviderTokenUsage,
    wasFallback = false,
    now = Date.now(),
    options?: {
      modelUsed?: string;
      modelSource?: 'api_response' | 'configured';
      responseTimeMs?: number;
    }
  ): void {
    const entry = this.state.get(id)!;
    this.rollDayIfNeeded(entry, now);
    entry.lastSuccessAt = now;
    entry.successCount += 1;
    entry.requestsToday += 1;
    if (wasFallback) entry.fallbackServedCount += 1;
    entry.consecutiveFailures = 0;
    entry.cooldownUntil = null;
    entry.authErrorLocked = false;
    entry.lastError = null;
    entry.lastErrorCategory = null;

    if (options?.modelUsed) {
      entry.lastModelUsed = options.modelUsed;
    }
    if (typeof options?.responseTimeMs === 'number' && Number.isFinite(options.responseTimeMs)) {
      const ms = Math.max(0, Math.round(options.responseTimeMs));
      entry.lastResponseTimeMs = ms;
      entry.responseTimeCount += 1;
      entry.responseTimeSumMs += ms;
      this.lastRequestResponseTimeMs = ms;
    }

    this.lastActiveProviderId = id;
    this.lastActiveModel = options?.modelUsed ?? entry.lastModelUsed ?? PROVIDER_DEFINITIONS[id].defaultModel;
    this.lastActiveModelSource = options?.modelSource ?? 'configured';
    this.lastRequestAt = now;
    this.lastRequestSucceeded = true;

    if (usage) {
      entry.promptTokens += Math.max(0, usage.promptTokens || 0);
      entry.completionTokens += Math.max(0, usage.completionTokens || 0);
      entry.totalTokens += Math.max(0, usage.totalTokens || 0);
    }
  }

  recordFailure(
    id: ProviderId,
    error: ClassifiedError,
    now = Date.now(),
    responseTimeMs?: number
  ): void {
    const entry = this.state.get(id)!;
    this.rollDayIfNeeded(entry, now);
    entry.failureCount += 1;
    entry.requestsToday += 1;
    entry.consecutiveFailures += 1;
    entry.lastError = error.message;
    entry.lastErrorCategory = error.category;
    if (typeof responseTimeMs === 'number' && Number.isFinite(responseTimeMs)) {
      entry.lastResponseTimeMs = Math.max(0, Math.round(responseTimeMs));
    }
    this.lastRequestAt = now;
    this.lastRequestSucceeded = false;

    if (error.category === 'auth_error') {
      entry.authErrorLocked = true;
      entry.cooldownUntil = null;
    } else if (error.category === 'daily_quota_exhausted') {
      entry.dailyQuotaResetAt =
        error.retryAfterMs && error.retryAfterMs > 0
          ? now + error.retryAfterMs
          : getNextUtcMidnightMs(now);
    } else if (error.category === 'rate_limit') {
      const backoffCooldown = Math.min(5 * 60_000, 15_000 * Math.pow(2, Math.min(entry.consecutiveFailures - 1, 4)));
      const duration = error.retryAfterMs && error.retryAfterMs > 0 ? error.retryAfterMs : backoffCooldown;
      entry.cooldownUntil = now + duration;
    } else if (error.category === 'server_error' || error.category === 'timeout' || error.category === 'network_error') {
      const cooldown = Math.min(90_000, 10_000 * Math.pow(2, Math.min(entry.consecutiveFailures - 1, 3)));
      entry.cooldownUntil = now + cooldown;
    }
  }

  recordFallbackEvent(entry: Omit<FallbackHistoryEntry, 'id'>): void {
    const id = `fb_${entry.timestamp}_${Math.random().toString(36).slice(2, 7)}`;
    this.fallbackHistory.unshift({ ...entry, id });
    if (this.fallbackHistory.length > MAX_FALLBACK_HISTORY) {
      this.fallbackHistory.length = MAX_FALLBACK_HISTORY;
    }
  }

  getFallbackHistory(): FallbackHistoryEntry[] {
    return this.fallbackHistory.map((item) => ({ ...item }));
  }

  getLastActiveMeta(): {
    activeProviderId: ProviderId | null;
    activeModel: string | null;
    activeModelSource: 'api_response' | 'configured' | null;
    lastResponseTimeMs: number | null;
    lastRequestAt: number | null;
    lastRequestSucceeded: boolean | null;
  } {
    return {
      activeProviderId: this.lastActiveProviderId,
      activeModel: this.lastActiveModel,
      activeModelSource: this.lastActiveModelSource,
      lastResponseTimeMs: this.lastRequestResponseTimeMs,
      lastRequestAt: this.lastRequestAt,
      lastRequestSucceeded: this.lastRequestSucceeded,
    };
  }

  getStatus(id: ProviderId, configured: boolean, now = Date.now()): ProviderHealthStatus {
    if (!configured) return 'not_configured';
    const entry = this.state.get(id)!;
    this.rollDayIfNeeded(entry, now);

    if (entry.authErrorLocked) return 'auth_error';
    if (entry.dailyQuotaResetAt && now < entry.dailyQuotaResetAt) return 'quota_exhausted';
    if (entry.requestsToday >= entry.limits.dailyRequestLimit) return 'limit_reached';
    if (
      entry.limits.dailyTokenLimit !== null &&
      entry.totalTokens >= entry.limits.dailyTokenLimit
    ) {
      return 'limit_reached';
    }
    if (entry.cooldownUntil && now < entry.cooldownUntil) return 'cooldown';
    if (entry.consecutiveFailures >= 2) return 'degraded';
    return 'ready';
  }

  getSnapshot(
    id: ProviderId,
    configured: boolean,
    activeModel: string,
    now = Date.now()
  ): ProviderHealthSnapshot {
    const def = PROVIDER_DEFINITIONS[id];
    const entry = this.state.get(id)!;
    this.rollDayIfNeeded(entry, now);
    return {
      id,
      displayName: def.displayName,
      secretEnvName: def.secretEnvName,
      setupHint: def.setupHint,
      configured,
      status: this.getStatus(id, configured, now),
      priority: def.priority,
      activeModel,
      lastModelUsed: entry.lastModelUsed,
      lastResponseTimeMs: entry.lastResponseTimeMs,
      avgResponseTimeMs:
        entry.responseTimeCount > 0
          ? Math.round(entry.responseTimeSumMs / entry.responseTimeCount)
          : null,
      capabilities: { ...def.capabilities },
      lastSuccessAt: entry.lastSuccessAt,
      lastError: entry.lastError,
      lastErrorCategory: entry.lastErrorCategory,
      cooldownUntil: entry.cooldownUntil,
      dailyQuotaResetAt: entry.dailyQuotaResetAt,
      successCount: entry.successCount,
      failureCount: entry.failureCount,
      fallbackServedCount: entry.fallbackServedCount,
      requestsToday: entry.requestsToday,
      promptTokens: entry.promptTokens,
      completionTokens: entry.completionTokens,
      totalTokens: entry.totalTokens,
      limits: { ...entry.limits },
    };
  }
}
