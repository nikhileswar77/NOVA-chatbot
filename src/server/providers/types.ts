export type ProviderId = 'gemini' | 'groq' | 'openrouter';

export type ProviderRoutingPreference = 'auto' | ProviderId;

export type ProviderHealthStatus =
  | 'ready'
  | 'cooldown'
  | 'quota_exhausted'
  | 'auth_error'
  | 'limit_reached'
  | 'not_configured'
  | 'degraded';

export type ErrorCategory =
  | 'rate_limit'
  | 'daily_quota_exhausted'
  | 'auth_error'
  | 'invalid_request'
  | 'server_error'
  | 'timeout'
  | 'network_error'
  | 'model_not_found'
  | 'unsupported_capability'
  | 'empty_response'
  | 'unknown';

export interface ClassifiedError {
  category: ErrorCategory;
  statusCode: number;
  code: string;
  message: string;
  retryable: boolean;
  shouldFallback: boolean;
  retryAfterMs: number | null;
}

export interface ProviderCapabilities {
  text: boolean;
  streaming: boolean;
  vision: boolean;
  documents: boolean;
  stt: boolean;
  tts: boolean;
  realtimeAudio: boolean;
}

export interface ProviderDefinition {
  id: ProviderId;
  displayName: string;
  secretEnvName: string;
  setupHint: string;
  defaultModel: string;
  sttModel?: string;
  priority: number;
  isFreeTierRouter?: boolean;
  capabilities: ProviderCapabilities;
}

export interface ProviderUsageLimits {
  dailyRequestLimit: number;
  maxOutputTokens: number;
  dailyTokenLimit: number | null;
}

export interface ProviderHealthSnapshot {
  id: ProviderId;
  displayName: string;
  secretEnvName: string;
  setupHint: string;
  configured: boolean;
  status: ProviderHealthStatus;
  priority: number;
  activeModel: string;
  lastModelUsed: string | null;
  lastResponseTimeMs: number | null;
  avgResponseTimeMs: number | null;
  capabilities: ProviderCapabilities;
  lastSuccessAt: number | null;
  lastError: string | null;
  lastErrorCategory: ErrorCategory | null;
  cooldownUntil: number | null;
  dailyQuotaResetAt: number | null;
  successCount: number;
  failureCount: number;
  fallbackServedCount: number;
  requestsToday: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  limits: ProviderUsageLimits;
}

export interface FallbackTrailEntry {
  provider: ProviderId;
  providerName: string;
  outcome: 'succeeded' | 'failed' | 'skipped';
  category?: string;
  reason?: string;
  responseTimeMs?: number;
}

export interface FallbackHistoryEntry {
  id: string;
  timestamp: number;
  fromProvider: ProviderId | null;
  fromProviderName: string;
  toProvider: ProviderId | null;
  toProviderName: string;
  model: string | null;
  category: string;
  reason: string;
  responseTimeMs: number | null;
  succeeded: boolean;
}

export type RouterConnectionStatus = 'connected' | 'degraded' | 'unavailable' | 'idle';

export interface RoutingDiagnosticsSummary {
  activeProviderId: ProviderId | null;
  activeProviderName: string | null;
  activeModel: string | null;
  activeModelSource: 'api_response' | 'configured' | null;
  connectionStatus: RouterConnectionStatus;
  lastResponseTimeMs: number | null;
  lastRequestAt: number | null;
  fallbackHistory: FallbackHistoryEntry[];
}

export interface AttachmentInput {
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'text';
  data?: string;
  textContent?: string;
}

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: AttachmentInput[];
}

export interface ProviderRequestPayload {
  messages: ChatMessageInput[];
  systemInstruction: string;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  maxOutputTokens: number;
  hasImages: boolean;
  hasDocuments: boolean;
  signal?: AbortSignal;
}

export interface ProviderTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ProviderStreamResult {
  usage?: ProviderTokenUsage;
  modelUsed?: string;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  getModel(): string;
  isConfigured(): boolean;
  streamChat(
    req: ProviderRequestPayload,
    onDelta: (text: string) => void,
    onStatus?: (status: 'thinking') => void
  ): Promise<ProviderStreamResult>;
}
