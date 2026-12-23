import { useState } from 'react';
import { ChevronDown, ChevronRight, Mic, Volume2 } from 'lucide-react';
import type { VoiceDiagnostics } from '../types/nova';
import { formatBytesCompact } from '../utils/audioPcm';

interface VoiceDiagnosticsPanelProps {
  diagnostics: VoiceDiagnostics;
  onRestartMic?: () => void;
  onResumePlayback?: () => void;
  defaultOpen?: boolean;
}

function badgeTone(state: 'good' | 'warn' | 'bad' | 'neutral'): string {
  switch (state) {
    case 'good':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'warn':
      return 'text-amber-700 dark:text-amber-300';
    case 'bad':
      return 'text-rose-700 dark:text-rose-300';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function VoiceDiagnosticsPanel({
  diagnostics,
  onRestartMic,
  onResumePlayback,
  defaultOpen = false,
}: VoiceDiagnosticsPanelProps) {
  const [open, setOpen] = useState(defaultOpen);

  const micPermTone =
    diagnostics.micPermission === 'granted'
      ? 'good'
      : diagnostics.micPermission === 'denied'
        ? 'bad'
        : 'neutral';

  const micStreamTone =
    diagnostics.micStreamStatus === 'active'
      ? 'good'
      : diagnostics.micStreamStatus === 'muted'
        ? 'warn'
        : diagnostics.micStreamStatus === 'ended' || diagnostics.micStreamStatus === 'error'
          ? 'bad'
          : 'neutral';

  const geminiTone =
    diagnostics.geminiStatus === 'ready'
      ? 'good'
      : diagnostics.geminiStatus === 'connecting' || diagnostics.geminiStatus === 'reconnecting'
        ? 'warn'
        : diagnostics.geminiStatus === 'error' || diagnostics.geminiStatus === 'disconnected'
          ? 'bad'
          : 'neutral';

  const playbackTone =
    diagnostics.playbackStatus === 'playing'
      ? 'good'
      : diagnostics.playbackStatus === 'suspended' || diagnostics.playbackStatus === 'no-audio'
        ? 'warn'
        : diagnostics.playbackStatus === 'error'
          ? 'bad'
          : 'neutral';

  const inputCtxTone =
    diagnostics.inputAudioCtxState === 'running'
      ? 'good'
      : diagnostics.inputAudioCtxState === 'suspended'
        ? 'warn'
        : 'neutral';

  const outputCtxTone =
    diagnostics.outputAudioCtxState === 'running'
      ? 'good'
      : diagnostics.outputAudioCtxState === 'suspended'
        ? 'warn'
        : 'neutral';

  const hasMicIssue =
    diagnostics.micStreamStatus === 'ended' || diagnostics.micStreamStatus === 'error';
  const hasPlaybackSuspended = diagnostics.playbackStatus === 'suspended';

  return (
    <div className="mt-2.5 border-t border-slate-200/70 dark:border-white/[0.08] pt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="voice-diagnostics-toggle"
        className="w-full flex items-center justify-between text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer py-0.5"
      >
        <span className="inline-flex items-center gap-1">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          <span>Voice Diagnostics</span>
        </span>
        {diagnostics.lastError && !open && (
          <span className="text-[10px] text-amber-600 dark:text-amber-400 truncate max-w-[160px]">
            Issue detected
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="voice-diagnostics-panel"
          className="mt-2 rounded-xl bg-slate-100/80 dark:bg-black/35 border border-slate-200/80 dark:border-white/[0.08] p-2.5 text-[10.5px] font-mono leading-relaxed text-slate-700 dark:text-slate-300 space-y-1.5"
        >
          <div className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1">
            <span className="text-slate-500 dark:text-slate-500">Mic permission</span>
            <span className={`font-medium ${badgeTone(micPermTone)}`}>
              {diagnostics.micPermission}
            </span>

            <span className="text-slate-500 dark:text-slate-500">Mic stream</span>
            <span className={`font-medium truncate ${badgeTone(micStreamTone)}`}>
              {diagnostics.micStreamStatus}
              {diagnostics.captureEngine !== 'none' ? ` (${diagnostics.captureEngine})` : ''}
            </span>

            <span className="text-slate-500 dark:text-slate-500">Input activity</span>
            <span
              className={`font-medium ${
                diagnostics.inputSpeechDetected
                  ? 'text-sky-600 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {diagnostics.inputSpeechDetected ? 'speech detected' : 'quiet'} · RMS{' '}
              {diagnostics.inputAudioLevel.toFixed(2)}
            </span>

            <span className="text-slate-500 dark:text-slate-500">Audio sent</span>
            <span className="tabular-nums">
              {diagnostics.chunksSent} chunks ({formatBytesCompact(diagnostics.bytesSent)})
            </span>

            <span className="text-slate-500 dark:text-slate-500">Server received</span>
            <span className="tabular-nums">
              {diagnostics.serverChunksReceived} chunks (
              {formatBytesCompact(diagnostics.serverBytesReceived)})
              {diagnostics.droppedBeforeReady > 0
                ? ` · ${diagnostics.droppedBeforeReady} dropped`
                : ''}
            </span>

            <span className="text-slate-500 dark:text-slate-500">AudioContext</span>
            <span>
              in:{' '}
              <span className={badgeTone(inputCtxTone)}>
                {diagnostics.inputAudioCtxState}
                {diagnostics.inputSampleRate ? ` ${diagnostics.inputSampleRate}Hz` : ''}
              </span>
              {' · '}out:{' '}
              <span className={badgeTone(outputCtxTone)}>{diagnostics.outputAudioCtxState}</span>
            </span>

            <span className="text-slate-500 dark:text-slate-500">Gemini Live</span>
            <span className={`font-medium ${badgeTone(geminiTone)}`}>
              {diagnostics.geminiStatus}
            </span>

            <span className="text-slate-500 dark:text-slate-500">Model</span>
            <span className="truncate">{diagnostics.selectedModel}</span>

            <span className="text-slate-500 dark:text-slate-500">Last message</span>
            <span className="truncate">{diagnostics.lastMessageReceived}</span>

            <span className="text-slate-500 dark:text-slate-500">Last response</span>
            <span className="truncate">{diagnostics.lastResponseReceived}</span>

            <span className="text-slate-500 dark:text-slate-500">Playback</span>
            <span className={`font-medium ${badgeTone(playbackTone)}`}>
              {diagnostics.playbackStatus}
            </span>

            <span className="text-slate-500 dark:text-slate-500">Last error</span>
            <span
              className={
                diagnostics.lastError
                  ? 'text-amber-700 dark:text-amber-300 break-words'
                  : 'text-slate-500 dark:text-slate-500'
              }
            >
              {diagnostics.lastError ?? 'none'}
            </span>
          </div>

          {(hasMicIssue || hasPlaybackSuspended) && (
            <div className="flex items-center gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.08]">
              {hasMicIssue && onRestartMic && (
                <button
                  type="button"
                  onClick={onRestartMic}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white dark:bg-white/15 dark:text-white text-[10.5px] font-sans font-medium cursor-pointer hover:opacity-90"
                >
                  <Mic className="w-3 h-3" />
                  <span>Restart mic</span>
                </button>
              )}
              {hasPlaybackSuspended && onResumePlayback && (
                <button
                  type="button"
                  onClick={onResumePlayback}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10.5px] font-sans font-medium cursor-pointer hover:bg-blue-700"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Resume audio</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
