import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import type {
  ProviderHealthSnapshot,
  ProviderId,
  ProviderRoutingPreference,
  RouterConnectionStatus,
  RoutingDiagnosticsSummary,
  VoiceRoutingInfo,
} from '../types/nova';

interface ProviderDashboardProps {
  preferredProvider: ProviderRoutingPreference;
  onChangePreferredProvider: (pref: ProviderRoutingPreference) => void;
}

function statusMeta(status: ProviderHealthSnapshot['status']): {
  label: string;
  tone: string;
} {
  switch (status) {
    case 'ready':
      return {
        label: 'Ready',
        tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
      };
    case 'cooldown':
      return {
        label: 'Cooling down',
        tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
      };
    case 'quota_exhausted':
      return {
        label: 'Quota exhausted',
        tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25',
      };
    case 'auth_error':
      return {
        label: 'Auth failed',
        tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25',
      };
    case 'limit_reached':
      return {
        label: 'Limit reached',
        tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
      };
    case 'degraded':
      return {
        label: 'Degraded',
        tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
      };
    default:
      return {
        label: 'Not configured',
        tone: 'text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/20',
      };
  }
}

function formatTime(ts: number | null): string {
  if (!ts) return 'Never';
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatCooldown(cooldownUntil: number | null, quotaResetAt: number | null): string {
  const target = cooldownUntil ?? quotaResetAt;
  if (!target) return 'None';
  const diffSec = Math.ceil((target - Date.now()) / 1000);
  if (diffSec <= 0) return 'None';
  if (diffSec < 60) return `${diffSec}s remaining`;
  const mins = Math.ceil(diffSec / 60);
  if (mins < 60) return `${mins}m remaining`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m remaining`;
}

function formatResponseTime(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s (${Math.round(ms)}ms)`;
  return `${Math.round(ms)}ms`;
}

function connectionStatusMeta(status: RouterConnectionStatus): {
  label: string;
  tone: string;
} {
  switch (status) {
    case 'connected':
      return {
        label: 'Connected',
        tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
      };
    case 'degraded':
      return {
        label: 'Degraded',
        tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
      };
    case 'unavailable':
      return {
        label: 'Unavailable',
        tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25',
      };
    default:
      return {
        label: 'Idle',
        tone: 'text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/20',
      };
  }
}

export function ProviderDashboard({
  preferredProvider,
  onChangePreferredProvider,
}: ProviderDashboardProps) {
  const [providers, setProviders] = useState<ProviderHealthSnapshot[]>([]);
  const [diagnostics, setDiagnostics] = useState<RoutingDiagnosticsSummary | null>(null);
  const [voiceRouting, setVoiceRouting] = useState<VoiceRoutingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadProviders = useCallback(async () => {
    try {
      setFetchError(null);
      const res = await fetch('/api/providers');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        providers: ProviderHealthSnapshot[];
        diagnostics?: RoutingDiagnosticsSummary;
        voiceRouting: VoiceRoutingInfo;
      };
      setProviders(data.providers ?? []);
      setDiagnostics(data.diagnostics ?? null);
      setVoiceRouting(data.voiceRouting ?? null);
    } catch {
      setFetchError('Unable to load live provider health status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
    const id = window.setInterval(() => {
      void loadProviders();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [loadProviders]);

  const handleReset = async (providerId: ProviderId) => {
    setBusyId(providerId);
    try {
      const res = await fetch('/api/providers/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          providers: ProviderHealthSnapshot[];
          diagnostics?: RoutingDiagnosticsSummary;
        };
        setProviders(data.providers ?? []);
        if (data.diagnostics) setDiagnostics(data.diagnostics);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateLimit = async (
    providerId: ProviderId,
    dailyRequestLimit: number,
    maxOutputTokens: number
  ) => {
    setBusyId(providerId);
    try {
      const res = await fetch('/api/providers/limits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, dailyRequestLimit, maxOutputTokens }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          providers: ProviderHealthSnapshot[];
          diagnostics?: RoutingDiagnosticsSummary;
        };
        setProviders(data.providers ?? []);
        if (data.diagnostics) setDiagnostics(data.diagnostics);
      }
    } finally {
      setBusyId(null);
    }
  };

  const routingOptions: Array<{ id: ProviderRoutingPreference; label: string }> = [
    { id: 'auto', label: 'Auto (Gemini → Groq → OpenRouter)' },
    { id: 'gemini', label: 'Gemini only (test)' },
    { id: 'groq', label: 'Groq only (test)' },
    { id: 'openrouter', label: 'OpenRouter only (test)' },
  ];

  return (
    <div className="space-y-5" data-testid="provider-dashboard">
      {/* Routing Preference */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Routing mode
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Defaults to automatic failover when rate limits or outages occur.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProviders()}
            aria-label="Refresh provider status"
            title="Refresh provider status"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <select
          aria-label="Provider routing preference"
          value={preferredProvider}
          onChange={(e) => onChangePreferredProvider(e.target.value as ProviderRoutingPreference)}
          className="w-full rounded-xl px-3.5 py-2.5 text-sm bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500/60 cursor-pointer"
        >
          {routingOptions.map((opt) => (
            <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#111520]">
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {fetchError && (
        <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* Live Routing Diagnostics Summary */}
      <div
        data-testid="routing-diagnostics-panel"
        className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-500 shrink-0" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Diagnostics
            </h4>
          </div>
          {diagnostics && (() => {
            const conn = connectionStatusMeta(diagnostics.connectionStatus);
            return (
              <span
                data-testid="diagnostics-connection-status"
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${conn.tone}`}
              >
                {conn.label}
              </span>
            );
          })()}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="min-w-0">
            Active provider:{' '}
            <strong
              data-testid="diagnostics-active-provider"
              className="text-slate-900 dark:text-slate-100 font-medium break-words"
            >
              {diagnostics?.activeProviderName
                ? `${diagnostics.activeProviderName}${
                    diagnostics.activeModel ? ` · ${diagnostics.activeModel}` : ''
                  }`
                : 'Provider information unavailable'}
            </strong>
          </div>

          <div className="tabular-nums">
            Response time:{' '}
            <strong
              data-testid="diagnostics-response-time"
              className="font-mono text-slate-900 dark:text-slate-100 font-medium"
            >
              {formatResponseTime(diagnostics?.lastResponseTimeMs)}
            </strong>
          </div>

          <div>
            Connection status:{' '}
            <strong className="text-slate-800 dark:text-slate-200 font-medium">
              {diagnostics ? connectionStatusMeta(diagnostics.connectionStatus).label : 'Idle'}
            </strong>
          </div>

          <div>
            Last request:{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {formatTime(diagnostics?.lastRequestAt ?? null)}
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-1.5">
          <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
            Fallback history
          </div>
          {diagnostics && diagnostics.fallbackHistory.length > 0 ? (
            <div
              data-testid="diagnostics-fallback-history"
              className="space-y-1.5 max-h-40 overflow-y-auto nova-scroll pr-1"
            >
              {diagnostics.fallbackHistory.slice(0, 8).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg px-2.5 py-1.5 text-[10.5px] leading-snug bg-white/70 dark:bg-black/25 border border-slate-200/70 dark:border-white/[0.06] text-slate-600 dark:text-slate-300 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-slate-800 dark:text-slate-100">
                      {entry.fromProviderName} → {entry.toProviderName}
                      {entry.model ? ` (${entry.model})` : ''}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {formatTime(entry.timestamp)}
                      {typeof entry.responseTimeMs === 'number'
                        ? ` · ${formatResponseTime(entry.responseTimeMs)}`
                        : ''}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 break-words">
                    [{entry.category}] {entry.reason}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p
              data-testid="diagnostics-fallback-history"
              className="text-[11px] text-slate-500 dark:text-slate-400"
            >
              No fallback events recorded yet.
            </p>
          )}
        </div>
      </div>

      {/* Provider Cards */}
      <div className="space-y-3">
        {providers.map((p) => {
          const meta = statusMeta(p.status);
          const cooldown = formatCooldown(p.cooldownUntil, p.dailyQuotaResetAt);
          return (
            <div
              key={p.id}
              data-testid={`provider-card-${p.id}`}
              className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {p.displayName}
                    </h4>
                    <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                      #{p.priority}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${meta.tone}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Model: {p.activeModel}
                  </p>
                </div>

                {p.configured &&
                  (p.status === 'cooldown' ||
                    p.status === 'quota_exhausted' ||
                    p.status === 'auth_error' ||
                    p.status === 'degraded') && (
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => void handleReset(p.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/[0.08] cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-1.5">
                  <KeyRound className="w-3 h-3 shrink-0" />
                  <span>
                    {p.secretEnvName}:{' '}
                    <strong
                      className={
                        p.configured
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400 font-medium'
                      }
                    >
                      {p.configured ? 'Configured' : 'Missing'}
                    </strong>
                  </span>
                </div>

                <div className="tabular-nums">
                  Requests:{' '}
                  <strong className="text-slate-800 dark:text-slate-200 font-medium">
                    {p.successCount} ok / {p.failureCount} fail
                  </strong>
                </div>

                <div>
                  Last success:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {formatTime(p.lastSuccessAt)}
                  </span>
                </div>

                <div>
                  Cooldown:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {cooldown}
                  </span>
                </div>

                <div className="tabular-nums">
                  Today:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {p.requestsToday} / {p.limits.dailyRequestLimit}
                  </span>
                </div>

                <div className="tabular-nums">
                  Tokens tracked:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {p.totalTokens > 0 ? p.totalTokens.toLocaleString() : '—'}
                  </span>
                </div>

                <div className="tabular-nums">
                  Last / avg latency:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {p.lastResponseTimeMs !== null
                      ? `${formatResponseTime(p.lastResponseTimeMs)}${
                          p.avgResponseTimeMs !== null && p.successCount > 1
                            ? ` / avg ${formatResponseTime(p.avgResponseTimeMs)}`
                            : ''
                        }`
                      : '—'}
                  </span>
                </div>

                <div className="truncate">
                  Last model used:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {p.lastModelUsed || '—'}
                  </span>
                </div>
              </div>

              {!p.configured && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-200/50 dark:bg-white/[0.04] rounded-lg px-2.5 py-1.5 leading-snug">
                  {p.setupHint}
                </p>
              )}

              {p.lastError && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-500/[0.08] border border-amber-500/20 rounded-lg px-2.5 py-1.5 leading-snug break-words">
                  Last error: {p.lastError}
                </p>
              )}

              {/* Usage Limit Controls */}
              <div className="pt-1.5 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center gap-3 text-[11px]">
                <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span>Daily cap</span>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    defaultValue={p.limits.dailyRequestLimit}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val !== p.limits.dailyRequestLimit) {
                        void handleUpdateLimit(p.id, val, p.limits.maxOutputTokens);
                      }
                    }}
                    className="w-16 rounded-md px-1.5 py-0.5 bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span>Max tokens</span>
                  <input
                    type="number"
                    min={128}
                    max={8192}
                    step={128}
                    defaultValue={p.limits.maxOutputTokens}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val !== p.limits.maxOutputTokens) {
                        void handleUpdateLimit(p.id, p.limits.dailyRequestLimit, val);
                      }
                    }}
                    className="w-16 rounded-md px-1.5 py-0.5 bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 tabular-nums"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Voice Routing Overview */}
      {voiceRouting && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-2">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-sky-500" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Voice routing
            </h4>
          </div>
          <div className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 space-y-1">
            <p className="flex items-center gap-1.5">
              {voiceRouting.primaryRealtimeConfigured ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              )}
              <span>
                Primary real-time audio:{' '}
                <strong className="text-slate-800 dark:text-slate-200 font-medium">
                  Gemini Live ({voiceRouting.primaryRealtimeModel})
                </strong>
              </span>
            </p>
            <p>
              Fallback STT (used only if Gemini Live hits quota):{' '}
              <strong className="text-slate-800 dark:text-slate-200 font-medium">
                {voiceRouting.sttFallbackConfigured
                  ? `Groq Whisper (${voiceRouting.sttFallbackModel})`
                  : 'Browser speech recognition (add GROQ_API_KEY for Whisper)'}
              </strong>
            </p>
            <p>
              Fallback text brain: multi-provider router (Gemini → Groq → OpenRouter). Live audio
              packets are never sent to text-only endpoints.
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>
          API keys stay strictly server-side in AI Studio Secrets and are never displayed or sent
          to the browser. Free tiers have finite rate and daily caps.
        </span>
      </div>
    </div>
  );
}
