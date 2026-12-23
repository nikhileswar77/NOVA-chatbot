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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  mode?: NovaMode;
  attachments?: Attachment[];
  error?: boolean;
  errorCode?: string;
  streaming?: boolean;
  fromVoice?: boolean;
  languageLabel?: string;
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
