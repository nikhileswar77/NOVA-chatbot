import { useState } from 'react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { ChatMessage, NovaMode, ProviderRoutingPreference, ResponseStyle } from '../types/nova';

interface VoiceFallbackBoxProps {
  messages: ChatMessage[];
  mode: NovaMode;
  responseStyle: ResponseStyle;
  customInstructions: string;
  preferredProvider: ProviderRoutingPreference;
  languageHint?: string;
  onTurnCommitted?: (userText: string, assistantText: string, providerLabel?: string) => void;
}

export function VoiceFallbackBox({
  messages,
  mode,
  responseStyle,
  customInstructions,
  preferredProvider,
  languageHint,
  onTurnCommitted,
}: VoiceFallbackBoxProps) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [typedFallback, setTypedFallback] = useState('');
  const [recorderRef, setRecorderRef] = useState<MediaRecorder | null>(null);
  const [streamRef, setStreamRef] = useState<MediaStream | null>(null);
  const [lastResult, setLastResult] = useState<{
    transcript: string;
    reply: string;
    providerLabel: string;
    sttLabel: string;
    ttsLabel: string;
  } | null>(null);

  const submitFallback = async (payload: { audioBase64?: string; mimeType?: string; transcript?: string }) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusNote(payload.audioBase64 ? 'Transcribing & routing reply…' : 'Routing reply…');
    try {
      const res = await fetch('/api/voice/fallback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          languageHint,
          mode,
          responseStyle,
          customInstructions,
          preferredProvider,
          messages: messages
            .filter((m) => !m.error && m.content.trim())
            .slice(-16)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        transcript?: string;
        replyText?: string;
        providerName?: string;
        model?: string;
        sttProvider?: string;
        sttModel?: string;
        ttsAudioBase64?: string | null;
        ttsMimeType?: string | null;
        ttsProvider?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || `Fallback voice request failed (${res.status}).`);
        return;
      }

      const transcript = data.transcript ?? '';
      const reply = data.replyText ?? '';
      const providerLabel = `${data.providerName ?? 'AI Router'}${data.model ? ` · ${data.model}` : ''}`;
      const sttLabel =
        data.sttProvider === 'groq' ? `Groq Whisper (${data.sttModel})` : 'Text / Browser STT';
      const ttsLabel =
        data.ttsProvider === 'gemini-tts' ? 'Gemini TTS audio' : 'Text reply (browser TTS unavailable/off)';

      setLastResult({ transcript, reply, providerLabel, sttLabel, ttsLabel });
      onTurnCommitted?.(transcript, reply, providerLabel);
      setTypedFallback('');

      if (data.ttsAudioBase64 && data.ttsMimeType) {
        const audio = new Audio(`data:${data.ttsMimeType};base64,${data.ttsAudioBase64}`);
        await audio.play().catch(() => {
          setStatusNote('Reply ready — browser paused audio playback.');
        });
      }
      setStatusNote(null);
    } catch {
      setErrorMsg('Unable to reach the voice fallback endpoint.');
      setStatusNote(null);
    } finally {
      setBusy(false);
    }
  };

  const startRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Audio recording is unavailable here. Use the text fallback box below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        for (const t of stream.getTracks()) t.stop();
        setStreamRef(null);
        setRecorderRef(null);
        setRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          if (base64) {
            void submitFallback({ audioBase64: base64, mimeType: blob.type });
          } else {
            setErrorMsg('Captured recording was empty. Please try again.');
          }
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      setStreamRef(stream);
      setRecorderRef(recorder);
      setRecording(true);
      setStatusNote('Recording fallback clip… tap Stop when done.');
    } catch {
      setErrorMsg('Microphone permission denied or no microphone detected.');
    }
  };

  const stopRecording = () => {
    if (recorderRef && recorderRef.state !== 'inactive') {
      recorderRef.stop();
    } else if (streamRef) {
      for (const t of streamRef.getTracks()) t.stop();
      setStreamRef(null);
      setRecording(false);
    }
  };

  return (
    <div
      data-testid="voice-fallback-box"
      className="mb-3 rounded-2xl border border-sky-200 dark:border-sky-400/25 bg-sky-50/70 dark:bg-sky-500/[0.08] p-3 space-y-2.5 text-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-sky-900 dark:text-sky-100">
            Fallback Voice Mode (STT → Router → TTS)
          </p>
          <p className="text-[10.5px] text-sky-800/80 dark:text-sky-200/80 mt-0.5 leading-snug">
            Native Gemini Live audio is unavailable. Replies route through the text fallback chain
            (Gemini → Groq → OpenRouter).
          </p>
        </div>
        <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-300 shrink-0 mt-0.5" />
      </div>

      <div className="flex items-center gap-2">
        {!recording ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startRecording()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{busy ? 'Working…' : 'Record clip'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-rose-600 text-white hover:bg-rose-700 cursor-pointer shrink-0"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Stop & send</span>
          </button>
        )}

        <input
          type="text"
          value={typedFallback}
          onChange={(e) => setTypedFallback(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && typedFallback.trim() && !busy) {
              void submitFallback({ transcript: typedFallback.trim() });
            }
          }}
          placeholder="Or type message for router…"
          className="flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-[11px] bg-white/80 dark:bg-black/30 border border-sky-200 dark:border-white/10 text-slate-900 dark:text-slate-100 focus:outline-none"
        />
      </div>

      {statusNote && (
        <p className="text-[10.5px] text-sky-800 dark:text-sky-200">{statusNote}</p>
      )}
      {errorMsg && (
        <p className="text-[10.5px] text-amber-800 dark:text-amber-300 leading-snug">{errorMsg}</p>
      )}
      {lastResult && (
        <div className="rounded-xl bg-white/75 dark:bg-black/30 p-2.5 space-y-1 text-[11px]">
          <p className="text-slate-700 dark:text-slate-200">
            <strong>You:</strong> {lastResult.transcript}
          </p>
          <p className="text-slate-800 dark:text-slate-100">
            <strong>NOVA:</strong> {lastResult.reply}
          </p>
          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
            {lastResult.sttLabel} → {lastResult.providerLabel} → {lastResult.ttsLabel}
          </p>
        </div>
      )}
    </div>
  );
}
