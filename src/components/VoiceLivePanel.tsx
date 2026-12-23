import { useEffect, useRef, type MutableRefObject } from 'react';
import {
  AlertTriangle,
  Globe,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ChatMessage,
  LiveLanguageCode,
  NovaMode,
  OrbState,
  ProviderRoutingPreference,
  ResponseStyle,
  VoiceDiagnostics,
  VoiceSessionState,
} from '../types/nova';
import type { LiveVoiceError } from '../hooks/useGeminiLiveVoice';
import { SUPPORTED_VOICE_LANGUAGES, getLanguageOption } from '../config/languages';
import { formatDuration } from '../utils/audioPcm';
import { NovaOrb } from './NovaOrb';
import { VoiceDiagnosticsPanel } from './VoiceDiagnosticsPanel';
import { VoiceFallbackBox } from './VoiceFallbackBox';

interface VoiceLivePanelProps {
  status: VoiceSessionState;
  isMuted: boolean;
  userTranscript: string;
  assistantTranscript: string;
  error: LiveVoiceError | null;
  reconnectAttempt: number;
  activeModel: string;
  detectedLanguage: string | null;
  elapsedSeconds: number;
  sessionNotice: string | null;
  diagnostics: VoiceDiagnostics;
  audioLevelRef: MutableRefObject<number>;
  dark: boolean;
  voiceName: string;
  autoDetectLanguage: boolean;
  preferredLanguage: LiveLanguageCode;
  playbackVolume: number;
  onChangeLanguage: (autoDetect: boolean, code?: LiveLanguageCode) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onStopSpeaking: () => void;
  onRetry: () => void;
  onRestartMic: () => void;
  onResumePlayback: () => void;
  onEnd: () => void;
  fallbackMessages?: ChatMessage[];
  mode?: NovaMode;
  responseStyle?: ResponseStyle;
  customInstructions?: string;
  preferredProvider?: ProviderRoutingPreference;
  onFallbackTurnCommitted?: (userText: string, assistantText: string, label?: string) => void;
}

function mapStatusToOrb(status: VoiceSessionState): OrbState {
  if (status === 'error' || status === 'disconnected') return 'error';
  if (status === 'interrupted') return 'interrupted';
  if (status === 'speaking') return 'speaking';
  if (status === 'listening') return 'listening';
  if (status === 'processing' || status === 'connecting' || status === 'reconnecting') {
    return 'processing';
  }
  return 'idle';
}

function getStatusHeadline(
  status: VoiceSessionState,
  isMuted: boolean,
  reconnectAttempt: number,
  error: LiveVoiceError | null,
  diagnostics: VoiceDiagnostics
): string {
  switch (status) {
    case 'connecting':
      return 'Connecting to NOVA…';
    case 'reconnecting':
      return `Reconnecting (${reconnectAttempt}/3)…`;
    case 'disconnected':
      return 'Voice disconnected';
    case 'listening':
      if (diagnostics.micStreamStatus === 'ended' || diagnostics.micStreamStatus === 'error') {
        return 'Microphone disconnected';
      }
      if (isMuted) return 'Microphone muted';
      return diagnostics.inputSpeechDetected ? 'Hearing speech…' : 'Listening…';
    case 'processing':
      return 'Thinking…';
    case 'speaking':
      return diagnostics.playbackStatus === 'suspended' ? 'Audio paused' : 'Speaking';
    case 'interrupted':
      return 'Interrupted — listening…';
    case 'error':
      if (
        error?.code === 'NO_MIC' ||
        error?.code === 'MIC_DENIED' ||
        error?.code === 'MIC_BUSY' ||
        error?.code === 'MIC_UNSUPPORTED' ||
        error?.code === 'MIC_ERROR'
      ) {
        return 'Microphone unavailable';
      }
      if (error?.code === 'MISSING_API_KEY' || error?.code === 'API_KEY_INVALID') {
        return 'Authentication required';
      }
      if (error?.code === 'QUOTA_EXHAUSTED' || error?.code === 'RATE_LIMITED') {
        return 'API limit reached';
      }
      if (error?.code === 'PROCESSING_TIMEOUT') {
        return 'Response timed out';
      }
      return 'Connection issue';
    default:
      return 'Ready';
  }
}

export function VoiceLivePanel({
  status,
  isMuted,
  userTranscript,
  assistantTranscript,
  error,
  reconnectAttempt,
  activeModel,
  detectedLanguage,
  elapsedSeconds,
  sessionNotice,
  diagnostics,
  audioLevelRef,
  dark,
  voiceName,
  autoDetectLanguage,
  preferredLanguage,
  playbackVolume,
  onChangeLanguage,
  onChangeVolume,
  onToggleMute,
  onStopSpeaking,
  onRetry,
  onRestartMic,
  onResumePlayback,
  onEnd,
  fallbackMessages = [],
  mode = 'general',
  responseStyle = 'concise',
  customInstructions = '',
  preferredProvider = 'auto',
  onFallbackTurnCommitted,
}: VoiceLivePanelProps) {
  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);

  // Real audio-level progress bar driven strictly by RMS amplitude (no fake random motion)
  useEffect(() => {
    if (status === 'idle') return;
    let raf = 0;
    const tick = () => {
      const el = meterFillRef.current;
      if (el) {
        const level =
          (status === 'listening' && !isMuted && diagnostics.micStreamStatus === 'active') ||
          status === 'speaking'
            ? Math.min(1, Math.max(0, audioLevelRef.current))
            : 0;
        el.style.transform = `scaleX(${Math.max(0.02, level)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audioLevelRef, diagnostics.micStreamStatus, isMuted, status]);

  // Keep synchronized transcripts scrolled to the latest line
  useEffect(() => {
    const el = transcriptBoxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [userTranscript, assistantTranscript]);

  if (status === 'idle') return null;

  const orbState = mapStatusToOrb(status);
  const headline = getStatusHeadline(status, isMuted, reconnectAttempt, error, diagnostics);
  const prefOption = getLanguageOption(preferredLanguage);
  const activeLangDisplay = autoDetectLanguage
    ? detectedLanguage
      ? `Auto · ${detectedLanguage}`
      : 'Auto-detect (14 langs)'
    : `${prefOption.englishName}`;
  const selectValue = autoDetectLanguage ? 'auto' : preferredLanguage;
  const showTimer =
    status === 'listening' ||
    status === 'processing' ||
    status === 'speaking' ||
    status === 'interrupted';

  const isFailedState = status === 'error' || status === 'disconnected';
  const hasMicIssue =
    diagnostics.micStreamStatus === 'ended' || diagnostics.micStreamStatus === 'error';
  const hasSuspendedAudio = diagnostics.playbackStatus === 'suspended';

  const activityHint =
    status === 'speaking'
      ? diagnostics.playbackStatus === 'suspended'
        ? 'Browser paused audio output'
        : 'Playing voice response'
      : status === 'listening'
        ? hasMicIssue
          ? 'No active microphone stream'
          : isMuted
            ? 'Microphone muted'
            : diagnostics.inputSpeechDetected
              ? 'Receiving microphone audio'
              : 'Waiting for speech input'
        : status === 'processing'
          ? 'Waiting for Gemini response'
          : null;

  return (
    <div
      role="region"
      aria-label="Live voice conversation"
      data-testid="voice-live-panel"
      data-voice-status={status}
      className="fixed inset-x-0 bottom-0 sm:inset-auto sm:bottom-6 sm:right-6 z-40 sm:w-[420px] max-w-full max-h-[85vh] overflow-y-auto nova-scroll p-5 sm:rounded-3xl rounded-t-3xl nova-glass shadow-[0_24px_70px_rgba(0,0,0,0.28)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.68)] nova-rise"
    >
      {/* Header: live status, voice/language metadata & session duration */}
      <div className="flex items-start justify-between gap-3 mb-1.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-white leading-tight">
              {headline}
            </p>
            {showTimer && (
              <span
                className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                aria-label={`Session duration ${formatDuration(elapsedSeconds)}`}
              >
                {formatDuration(elapsedSeconds)}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {voiceName}
            <span aria-hidden="true" className="mx-1.5">·</span>
            {activeLangDisplay}
            <span aria-hidden="true" className="mx-1.5">·</span>
            {activeModel}
          </p>
        </div>

        <button
          type="button"
          onClick={onEnd}
          aria-label="End voice conversation"
          title="End conversation"
          className="inline-flex items-center justify-center w-8 h-8 rounded-full text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
      </div>

      {/* Central reactive orb */}
      <div className="flex items-center justify-center py-1.5">
        <NovaOrb
          state={orbState}
          size={118}
          dark={dark}
          audioLevelRef={audioLevelRef}
          onClick={status === 'speaking' ? onStopSpeaking : onToggleMute}
          ariaLabel={
            status === 'speaking'
              ? 'Interrupt NOVA speech'
              : isMuted
                ? 'Resume microphone'
                : 'Mute microphone'
          }
        />
      </div>

      {/* Real audio activity meter bar + honest capture indicator */}
      {!isFailedState && (
        <div className="mb-3 space-y-1">
          <div
            className="mx-auto w-44 h-1 rounded-full overflow-hidden bg-slate-200/80 dark:bg-white/[0.08]"
            aria-hidden="true"
          >
            <div
              ref={meterFillRef}
              className={`h-full origin-left rounded-full transition-colors duration-150 ${
                status === 'speaking'
                  ? 'bg-gradient-to-r from-blue-500 to-violet-500'
                  : status === 'interrupted'
                    ? 'bg-cyan-400'
                    : hasMicIssue
                      ? 'bg-rose-500'
                      : isMuted
                        ? 'bg-slate-400/50'
                        : diagnostics.inputSpeechDetected
                          ? 'bg-sky-400'
                          : 'bg-slate-400/60'
              }`}
              style={{ transform: 'scaleX(0.02)' }}
            />
          </div>
          {activityHint && (
            <p className="text-center text-[10.5px] text-slate-500 dark:text-slate-400">
              {activityHint}
            </p>
          )}
        </div>
      )}

      {/* Session warning / mic recovery / playback blocked notice */}
      {sessionNotice && !error && (
        <div className="mb-2.5 flex items-start justify-between gap-2 rounded-xl px-3 py-2 text-[11px] leading-snug text-amber-900 dark:text-amber-100 bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/25">
          <span>{sessionNotice}</span>
          {hasSuspendedAudio && (
            <button
              type="button"
              onClick={onResumePlayback}
              className="shrink-0 font-semibold text-blue-600 dark:text-blue-300 hover:underline cursor-pointer"
            >
              Resume
            </button>
          )}
          {hasMicIssue && !hasSuspendedAudio && (
            <button
              type="button"
              onClick={onRestartMic}
              className="shrink-0 font-semibold text-blue-600 dark:text-blue-300 hover:underline cursor-pointer"
            >
              Restart
            </button>
          )}
        </div>
      )}

      {/* Error warning notice with honest fallback hint */}
      {error && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed text-amber-900 dark:text-amber-100 bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/25"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p>{error.message}</p>
            <p className="text-[11px] opacity-80">
              Text chat remains fully available while voice is disconnected.
            </p>
          </div>
        </div>
      )}

      {/* Explicit fallback voice mode when Gemini Live hits quota or rate limit */}
      {error &&
        (error.code === 'QUOTA_EXHAUSTED' || error.code === 'RATE_LIMITED') && (
          <VoiceFallbackBox
            messages={fallbackMessages}
            mode={mode}
            responseStyle={responseStyle}
            customInstructions={customInstructions}
            preferredProvider={preferredProvider}
            languageHint={autoDetectLanguage ? undefined : preferredLanguage}
            onTurnCommitted={onFallbackTurnCommitted}
          />
        )}

      {/* Synchronized live transcription */}
      <div
        ref={transcriptBoxRef}
        className="mb-3 max-h-[112px] overflow-y-auto nova-scroll space-y-2 rounded-2xl bg-slate-100/70 dark:bg-white/[0.035] border border-slate-200/70 dark:border-white/[0.07] px-3.5 py-2.5 min-h-[52px]"
      >
        {userTranscript ? (
          <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
            <span className="font-semibold text-sky-600 dark:text-sky-400 mr-1.5">You</span>
            {userTranscript}
          </p>
        ) : (
          !assistantTranscript &&
          !error && (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
              {status === 'connecting' || status === 'reconnecting'
                ? 'Establishing real-time Gemini Live audio…'
                : isMuted
                  ? 'Microphone muted — resume whenever you are ready.'
                  : 'Speak naturally in English, Telugu, Hindi, or any supported language.'}
            </p>
          )
        )}

        {assistantTranscript && (
          <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-100">
            <span className="font-semibold text-violet-600 dark:text-violet-400 mr-1.5">NOVA</span>
            {assistantTranscript}
          </p>
        )}
      </div>

      {/* Live in-session language switcher & playback volume */}
      {!isFailedState && (
        <div className="flex items-center justify-between gap-2.5 mb-3">
          <label className="flex items-center gap-1.5 min-w-0 flex-1 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-white/[0.04] px-2.5 py-1.5">
            <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="sr-only">Voice language</span>
            <select
              aria-label="Switch voice language"
              value={selectValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'auto') {
                  onChangeLanguage(true);
                } else {
                  onChangeLanguage(false, v as LiveLanguageCode);
                }
              }}
              className="w-full bg-transparent text-[11px] font-medium text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer truncate"
            >
              <option value="auto" className="bg-white dark:bg-[#111520]">
                Auto-detect (14 languages)
              </option>
              {SUPPORTED_VOICE_LANGUAGES.map((lang) => (
                <option
                  key={lang.code}
                  value={lang.code}
                  className="bg-white dark:bg-[#111520]"
                >
                  {lang.englishName} ({lang.nativeName})
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onChangeVolume(playbackVolume > 0 ? 0 : 1)}
              aria-label={playbackVolume > 0 ? 'Mute audio output' : 'Restore audio output'}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              {playbackVolume > 0 ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-amber-500" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={playbackVolume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Playback volume"
              className="w-16 accent-blue-600 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Controls: Mute/Resume, Restart mic, Resume audio, Interrupt/Stop, Retry, End */}
      <div className="flex items-center justify-center flex-wrap gap-2">
        {!isFailedState && !hasMicIssue && (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Resume microphone' : 'Mute microphone'}
            className={`inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
              isMuted
                ? 'bg-amber-500 text-white shadow-sm hover:bg-amber-600'
                : 'bg-slate-900 text-white dark:bg-white/[0.1] dark:text-white hover:bg-slate-800 dark:hover:bg-white/[0.16]'
            }`}
          >
            {isMuted ? (
              <>
                <MicOff className="w-4 h-4" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>Mute</span>
              </>
            )}
          </button>
        )}

        {!isFailedState && hasMicIssue && (
          <button
            type="button"
            onClick={onRestartMic}
            aria-label="Restart microphone"
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Mic className="w-4 h-4" />
            <span>Restart mic</span>
          </button>
        )}

        {!isFailedState && hasSuspendedAudio && (
          <button
            type="button"
            onClick={onResumePlayback}
            aria-label="Resume audio playback"
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4" />
            <span>Resume audio</span>
          </button>
        )}

        {status === 'speaking' && !hasSuspendedAudio && (
          <button
            type="button"
            onClick={onStopSpeaking}
            aria-label="Interrupt NOVA"
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium bg-violet-600 text-white hover:bg-violet-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>Interrupt</span>
          </button>
        )}

        {isFailedState && (
          <button
            type="button"
            onClick={onRetry}
            aria-label="Retry voice connection"
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Retry connection</span>
          </button>
        )}

        <button
          type="button"
          onClick={onEnd}
          aria-label="End conversation"
          className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-xs font-medium border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-500/12 dark:hover:text-rose-300 dark:hover:border-rose-500/30 transition-colors cursor-pointer whitespace-nowrap"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span>End</span>
        </button>
      </div>

      {/* Collapsible developer Voice Diagnostics panel (hidden by default) */}
      <VoiceDiagnosticsPanel
        diagnostics={diagnostics}
        onRestartMic={onRestartMic}
        onResumePlayback={onResumePlayback}
      />
    </div>
  );
}
