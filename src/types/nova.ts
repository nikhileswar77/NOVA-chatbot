export type NovaMode =
  | 'general'
  | 'study'
  | 'creative'
  | 'developer'
  | 'research'
  | 'personal';

export type ResponseStyle = 'concise' | 'balanced' | 'detailed';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type ThemePreference = 'dark' | 'light';

export type OrbState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted'
  | 'error';

export type VoiceSessionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export type LiveLanguageCode =
  | 'en'
  | 'te'
  | 'hi'
  | 'ta'
  | 'kn'
  | 'ml'
  | 'bn'
  | 'mr'
  | 'gu'
  | 'es'
  | 'fr'
  | 'de'
  | 'ja'
  | 'ko';

export type SpeakingPace = 'calm' | 'natural' | 'brisk';

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unknown';

export type MicStreamStatus = 'idle' | 'active' | 'muted' | 'ended' | 'error';

export type GeminiConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'ready'
  | 'reconnecting'
  | 'error';

export type PlaybackStatus = 'idle' | 'playing' | 'suspended' | 'no-audio' | 'error';

export interface VoiceDiagnostics {
  micPermission: MicPermissionState;
  micStreamStatus: MicStreamStatus;
  micTrackLabel: string;
  captureEngine: 'worklet' | 'script-processor' | 'none';
  inputSampleRate: number | null;
  inputAudioLevel: number;
  inputSpeechDetected: boolean;
  chunksSent: number;
  bytesSent: number;
  serverChunksReceived: number;
  serverBytesReceived: number;
  droppedBeforeReady: number;
  inputAudioCtxState: AudioContextState | 'none';
  outputAudioCtxState: AudioContextState | 'none';
  geminiStatus: GeminiConnectionStatus;
  selectedModel: string;
  lastMessageReceived: string;
  lastResponseReceived: string;
  playbackStatus: PlaybackStatus;
  lastError: string | null;
}

export interface LiveVoicePreset {
  id: string;
  name: string;
  tone: string;
}

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document' | 'text';
  data?: string;
  previewUrl?: string;
  textContent?: string;
}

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

export interface ProviderHealthSnapshot {
  id: ProviderId;
  displayName: string;
  secretEnvName: string;
  setupHint: string;
  configured: boolean;
  status: ProviderHealthStatus;
  priority: number;
  activeModel: string;
  lastModelUsed?: string | null;
  lastResponseTimeMs?: number | null;
  avgResponseTimeMs?: number | null;
  capabilities: {
    text: boolean;
    streaming: boolean;
    vision: boolean;
    documents: boolean;
    stt: boolean;
    tts: boolean;
    realtimeAudio: boolean;
  };
  lastSuccessAt: number | null;
  lastError: string | null;
  lastErrorCategory: string | null;
  cooldownUntil: number | null;
  dailyQuotaResetAt: number | null;
  successCount: number;
  failureCount: number;
  fallbackServedCount: number;
  requestsToday: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  limits: {
    dailyRequestLimit: number;
    maxOutputTokens: number;
    dailyTokenLimit: number | null;
  };
}

export interface VoiceRoutingInfo {
  primaryRealtimeProvider: string;
  primaryRealtimeModel: string;
  primaryRealtimeConfigured: boolean;
  sttFallbackProvider: 'groq' | 'browser';
  sttFallbackModel: string;
  sttFallbackConfigured: boolean;
  textRouterFallbackAvailable: boolean;
  ttsFallbackProvider: string;
}

export type StreamProcessingStatus = 'connecting' | 'thinking' | 'responding';

export interface ProviderErrorDetail {
  provider: ProviderId;
  category: string;
  message: string;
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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  mode?: NovaMode;
  attachments?: Attachment[];
  error?: boolean;
  errorCode?: string;
  attemptedProviders?: ProviderId[];
  errorDetails?: ProviderErrorDetail[];
  streaming?: boolean;
  streamStatus?: StreamProcessingStatus;
  fromVoice?: boolean;
  languageLabel?: string;
  providerId?: ProviderId;
  providerName?: string;
  providerModel?: string;
  providerConfiguredModel?: string;
  providerModelSource?: 'api_response' | 'configured';
  responseTimeMs?: number;
  connectionStatus?: RouterConnectionStatus;
  fallbackTrail?: FallbackTrailEntry[];
  fallbackUsed?: boolean;
  fallbackReason?: string;
}

export interface Conversation {
  id: string;
  title: string;
  mode: NovaMode;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface NovaSettings {
  theme: ThemePreference;
  responseStyle: ResponseStyle;
  thinkingLevel: ThinkingLevel;
  customInstructions: string;
  preferredProvider: ProviderRoutingPreference;
  liveVoiceName: string;
  autoDetectLanguage: boolean;
  preferredLanguage: LiveLanguageCode;
  multilingualMode: boolean;
  speakingPace: SpeakingPace;
  pauseToleranceMs: number;
  playbackVolume: number;
  selectedMicId: string;
  saveVoiceHistory: boolean;
  enterToSend: boolean;
}
