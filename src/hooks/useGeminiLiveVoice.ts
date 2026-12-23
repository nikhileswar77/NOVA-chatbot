import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GeminiConnectionStatus,
  LiveLanguageCode,
  MicPermissionState,
  MicStreamStatus,
  NovaMode,
  PlaybackStatus,
  ResponseStyle,
  SpeakingPace,
  VoiceDiagnostics,
  VoiceSessionState,
} from '../types/nova';
import { getLanguageOption } from '../config/languages';
import {
  base64ToInt16,
  computeRmsLevel,
  detectLikelyLanguage,
  downsampleFloat32,
  evaluateTurnAudioOutcome,
  float32ToInt16Pcm,
  formatTimestampShort,
  getReconnectDelayMs,
  int16ToBase64,
  int16ToFloat32,
  isNonRecoverableVoiceError,
  isVoiceActivityDetected,
} from '../utils/audioPcm';

const TARGET_INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const MAX_RECONNECT_ATTEMPTS = 3;
const INTERRUPT_FLASH_MS = 450;
const PROCESSING_WATCHDOG_MS = 18_000;
const DIAGNOSTICS_THROTTLE_MS = 250;

/**
 * Inline AudioWorklet processor running off the main thread for rock-solid,
 * glitch-free PCM capture without ScriptProcessorNode stalls or GC drops.
 * Emits ~2048-sample Float32 frames (~42ms at 48kHz, ~46ms at 44.1kHz).
 */
const CAPTURE_WORKLET_CODE = `
class NovaPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    let i = 0;
    while (i < channel.length) {
      const remaining = this._buffer.length - this._offset;
      const toCopy = Math.min(remaining, channel.length - i);
      this._buffer.set(channel.subarray(i, i + toCopy), this._offset);
      this._offset += toCopy;
      i += toCopy;
      if (this._offset >= this._buffer.length) {
        const chunk = this._buffer.slice(0);
        this.port.postMessage(chunk, [chunk.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('nova-pcm-capture', NovaPcmCaptureProcessor);
`;

export interface LiveVoiceConfig {
  mode: NovaMode;
  responseStyle: ResponseStyle;
  customInstructions: string;
  voiceName: string;
  autoDetectLanguage: boolean;
  preferredLanguage: LiveLanguageCode;
  multilingualMode: boolean;
  speakingPace: SpeakingPace;
  pauseToleranceMs: number;
  playbackVolume: number;
  selectedMicId: string;
  getHistorySummary: () => string;
  onTurnCommitted?: (userText: string, assistantText: string, languageLabel?: string) => void;
}

export interface LiveVoiceError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

function createInitialDiagnostics(): VoiceDiagnostics {
  return {
    micPermission: 'unknown',
    micStreamStatus: 'idle',
    micTrackLabel: '—',
    captureEngine: 'none',
    inputSampleRate: null,
    inputAudioLevel: 0,
    inputSpeechDetected: false,
    chunksSent: 0,
    bytesSent: 0,
    serverChunksReceived: 0,
    serverBytesReceived: 0,
    droppedBeforeReady: 0,
    inputAudioCtxState: 'none',
    outputAudioCtxState: 'none',
    geminiStatus: 'disconnected',
    selectedModel: 'gemini-3.8-live',
    lastMessageReceived: '—',
    lastResponseReceived: '—',
    playbackStatus: 'idle',
    lastError: null,
  };
}

export function useGeminiLiveVoice(config: LiveVoiceConfig) {
  const [status, setStatus] = useState<VoiceSessionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const [error, setError] = useState<LiveVoiceError | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [activeModel, setActiveModel] = useState<string>('gemini-3.8-live');
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [availableMics, setAvailableMics] = useState<AudioInputDevice[]>([]);
  const [micPermission, setMicPermission] = useState<MicPermissionState>('unknown');
  const [diagnostics, setDiagnostics] = useState<VoiceDiagnostics>(createInitialDiagnostics);

  // Live audio amplitude refs (0..1) read by NovaOrb & meter bars at 60fps with zero re-renders
  const audioLevelRef = useRef(0);
  const inputAudioLevelRef = useRef(0);
  const outputAudioLevelRef = useRef(0);

  const configRef = useRef(config);
  const statusRef = useRef<VoiceSessionState>('idle');
  const mutedRef = useRef(false);
  const activeSessionRef = useRef(false);
  const intentionalCloseRef = useRef(false);
  const sessionGenRef = useRef(0);
  const connectLockRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);
  const interruptTimerRef = useRef<number | null>(null);
  const processingWatchdogRef = useRef<number | null>(null);
  const speakingWatchTimerRef = useRef<number | null>(null);
  const resumeHandleRef = useRef<string | null>(null);
  const sessionStartMsRef = useRef<number | null>(null);
  const detectedLangRef = useRef<string | null>(null);

  // Diagnostics live refs (batched to React state to avoid frame drops)
  const diagRef = useRef<VoiceDiagnostics>(createInitialDiagnostics());
  const diagEmitTimerRef = useRef<number | null>(null);
  const lastDiagFlushMsRef = useRef(0);
  const micPermissionRef = useRef<MicPermissionState>('unknown');

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const inputSilentGainRef = useRef<GainNode | null>(null);
  const captureReadyRef = useRef(false);

  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const meterRafRef = useRef<number | null>(null);
  const analyserDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const userTurnFinalRef = useRef('');
  const userTurnInterimRef = useRef('');
  const assistantTurnRef = useRef('');
  const currentTurnAudioChunksRef = useRef(0);
  const ignoreCurrentTurnAudioRef = useRef(false);
  const speechHoldUntilRef = useRef(0);

  useEffect(() => {
    configRef.current = config;
    if (outputGainRef.current) {
      outputGainRef.current.gain.value = Math.min(1, Math.max(0, config.playbackVolume));
    }
  }, [config]);

  const flushDiagnostics = useCallback((immediate = false) => {
    diagRef.current = {
      ...diagRef.current,
      micPermission: micPermissionRef.current,
      inputAudioCtxState: inputCtxRef.current?.state ?? 'none',
      outputAudioCtxState: outputCtxRef.current?.state ?? 'none',
    };
    const now = Date.now();
    if (immediate || now - lastDiagFlushMsRef.current >= DIAGNOSTICS_THROTTLE_MS) {
      if (diagEmitTimerRef.current !== null) {
        window.clearTimeout(diagEmitTimerRef.current);
        diagEmitTimerRef.current = null;
      }
      lastDiagFlushMsRef.current = now;
      setDiagnostics({ ...diagRef.current });
      return;
    }
    if (diagEmitTimerRef.current === null) {
      diagEmitTimerRef.current = window.setTimeout(() => {
        diagEmitTimerRef.current = null;
        lastDiagFlushMsRef.current = Date.now();
        setDiagnostics({
          ...diagRef.current,
          micPermission: micPermissionRef.current,
          inputAudioCtxState: inputCtxRef.current?.state ?? 'none',
          outputAudioCtxState: outputCtxRef.current?.state ?? 'none',
        });
      }, DIAGNOSTICS_THROTTLE_MS);
    }
  }, []);

  const updateDiag = useCallback(
    (patch: Partial<VoiceDiagnostics>, immediate = false) => {
      diagRef.current = { ...diagRef.current, ...patch };
      flushDiagnostics(immediate);
    },
    [flushDiagnostics]
  );

  const setStatusSynced = useCallback(
    (next: VoiceSessionState) => {
      statusRef.current = next;
      setStatus(next);
      const geminiMap: Record<VoiceSessionState, GeminiConnectionStatus | null> = {
        idle: 'disconnected',
        connecting: 'connecting',
        reconnecting: 'reconnecting',
        disconnected: 'disconnected',
        listening: 'ready',
        processing: 'ready',
        speaking: 'ready',
        interrupted: 'ready',
        error: null,
      };
      const mapped = geminiMap[next];
      if (mapped !== null) {
        diagRef.current.geminiStatus = mapped;
        flushDiagnostics(true);
      }
    },
    [flushDiagnostics]
  );

  const clearProcessingWatchdog = useCallback(() => {
    if (processingWatchdogRef.current !== null) {
      window.clearTimeout(processingWatchdogRef.current);
      processingWatchdogRef.current = null;
    }
  }, []);

  const armProcessingWatchdog = useCallback(() => {
    clearProcessingWatchdog();
    processingWatchdogRef.current = window.setTimeout(() => {
      processingWatchdogRef.current = null;
      if (activeSessionRef.current && statusRef.current === 'processing') {
        const msg =
          'NOVA did not receive a response from Gemini in time. Tap Retry connection to restart the voice stream.';
        updateDiag(
          {
            lastError: msg,
            geminiStatus: 'error',
            playbackStatus: 'idle',
          },
          true
        );
        setStatusSynced('error');
        setError({
          code: 'PROCESSING_TIMEOUT',
          message: msg,
          recoverable: true,
        });
      }
    }, PROCESSING_WATCHDOG_MS);
  }, [clearProcessingWatchdog, setStatusSynced, updateDiag]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined') return;
    if (navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        const nextState: MicPermissionState =
          res.state === 'granted' || res.state === 'denied' || res.state === 'prompt'
            ? res.state
            : 'unknown';
        micPermissionRef.current = nextState;
        setMicPermission(nextState);
        flushDiagnostics(true);
        res.onchange = () => {
          const updated: MicPermissionState =
            res.state === 'granted' || res.state === 'denied' || res.state === 'prompt'
              ? res.state
              : 'unknown';
          micPermissionRef.current = updated;
          setMicPermission(updated);
          flushDiagnostics(true);
        };
      } catch {
        // Browser may not support microphone permission query
      }
    }

    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      setAvailableMics(mics);
    } catch {
      // Ignore device enumeration errors
    }
  }, [flushDiagnostics]);

  useEffect(() => {
    void refreshDevices();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) return;
    const onChange = () => {
      void refreshDevices();
    };
    md.addEventListener('devicechange', onChange);
    return () => md.removeEventListener('devicechange', onChange);
  }, [refreshDevices]);

  // Session duration counter while active
  useEffect(() => {
    const isConnected =
      status === 'listening' ||
      status === 'processing' ||
      status === 'speaking' ||
      status === 'interrupted';

    if (!isConnected) {
      if (status === 'idle' || status === 'disconnected') {
        sessionStartMsRef.current = null;
        setElapsedSeconds(0);
      }
      return;
    }

    if (sessionStartMsRef.current === null) {
      sessionStartMsRef.current = Date.now();
    }
    const tick = () => {
      if (sessionStartMsRef.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const stopOutputMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
  }, []);

  const startOutputMeter = useCallback(() => {
    if (meterRafRef.current !== null) return;
    const tick = () => {
      const analyser = outputAnalyserRef.current;
      if (analyser && activeSourcesRef.current.size > 0) {
        if (!analyserDataRef.current || analyserDataRef.current.length !== analyser.fftSize) {
          analyserDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        analyser.getByteTimeDomainData(analyserDataRef.current);
        let sumSq = 0;
        const arr = analyserDataRef.current;
        for (let i = 0; i < arr.length; i++) {
          const norm = (arr[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / arr.length);
        const outLevel = Math.min(1, rms * 3.4);
        outputAudioLevelRef.current = outLevel;
        if (statusRef.current === 'speaking') {
          audioLevelRef.current = outLevel;
        }
      } else {
        outputAudioLevelRef.current *= 0.82;
        if (statusRef.current === 'speaking') {
          audioLevelRef.current = outputAudioLevelRef.current;
        }
      }
      if (activeSessionRef.current) {
        meterRafRef.current = requestAnimationFrame(tick);
      } else {
        meterRafRef.current = null;
      }
    };
    meterRafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    if (speakingWatchTimerRef.current !== null) {
      window.clearTimeout(speakingWatchTimerRef.current);
      speakingWatchTimerRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already ended buffer source
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current && outputCtxRef.current.state !== 'closed') {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    outputAudioLevelRef.current = 0;
    if (statusRef.current === 'speaking') {
      audioLevelRef.current = 0;
    }
    if (diagRef.current.playbackStatus === 'playing') {
      updateDiag({ playbackStatus: 'idle' }, true);
    }
  }, [updateDiag]);

  const clearInterruptTimer = useCallback(() => {
    if (interruptTimerRef.current !== null) {
      window.clearTimeout(interruptTimerRef.current);
      interruptTimerRef.current = null;
    }
  }, []);

  const flashInterruptedState = useCallback(() => {
    clearInterruptTimer();
    setStatusSynced('interrupted');
    interruptTimerRef.current = window.setTimeout(() => {
      interruptTimerRef.current = null;
      if (activeSessionRef.current && statusRef.current === 'interrupted') {
        setStatusSynced('listening');
      }
    }, INTERRUPT_FLASH_MS);
  }, [clearInterruptTimer, setStatusSynced]);

  const commitPendingTurn = useCallback(() => {
    const u = (userTurnFinalRef.current || userTurnInterimRef.current).trim();
    const a = assistantTurnRef.current.trim();
    if (u || a) {
      const langLabel =
        detectedLangRef.current ??
        getLanguageOption(configRef.current.preferredLanguage).englishName;
      configRef.current.onTurnCommitted?.(u, a, langLabel);
    }
    userTurnFinalRef.current = '';
    userTurnInterimRef.current = '';
    assistantTurnRef.current = '';
    currentTurnAudioChunksRef.current = 0;
  }, []);

  const scheduleReturnToListening = useCallback(
    (checkTextWithoutAudio = false, serverHadAudio?: boolean) => {
      clearProcessingWatchdog();
      if (speakingWatchTimerRef.current !== null) {
        window.clearTimeout(speakingWatchTimerRef.current);
      }

      if (checkTextWithoutAudio) {
        const outcome = evaluateTurnAudioOutcome(
          assistantTurnRef.current,
          currentTurnAudioChunksRef.current,
          serverHadAudio
        );
        if (outcome === 'text_without_audio') {
          const warn = 'NOVA replied with text, but no audio stream was returned for this turn.';
          setSessionNotice(warn);
          updateDiag({ playbackStatus: 'no-audio', lastError: warn }, true);
        }
      }

      const ctx = outputCtxRef.current;
      const isSuspended = ctx && ctx.state === 'suspended';
      const remainingMs =
        ctx && !isSuspended
          ? Math.max(80, (nextStartTimeRef.current - ctx.currentTime) * 1000 + 160)
          : 160;

      speakingWatchTimerRef.current = window.setTimeout(() => {
        speakingWatchTimerRef.current = null;
        if (!activeSessionRef.current) return;
        // If playback context is suspended while sources are queued, don't spin forever in SPEAKING
        if (outputCtxRef.current?.state === 'suspended' && activeSourcesRef.current.size > 0) {
          stopPlaybackQueue();
          updateDiag(
            {
              playbackStatus: 'suspended',
              lastError: 'Audio playback is paused by the browser. Tap Resume audio to hear NOVA.',
            },
            true
          );
          setSessionNotice(
            'Audio playback is paused by your browser. Tap Resume audio to enable spoken replies.'
          );
        }
        if (activeSourcesRef.current.size === 0 || outputCtxRef.current?.state !== 'running') {
          commitPendingTurn();
          if (statusRef.current === 'speaking' || statusRef.current === 'processing') {
            if (diagRef.current.playbackStatus === 'playing') {
              updateDiag({ playbackStatus: 'idle' }, true);
            }
            setStatusSynced('listening');
          }
        }
      }, remainingMs);
    },
    [clearProcessingWatchdog, commitPendingTurn, setStatusSynced, stopPlaybackQueue, updateDiag]
  );

  const ensureOutputAudio = useCallback(async () => {
    if (!outputCtxRef.current || outputCtxRef.current.state === 'closed') {
      const ctx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
      ctx.onstatechange = () => {
        flushDiagnostics(true);
        if (ctx.state === 'suspended' && activeSourcesRef.current.size > 0) {
          updateDiag({ playbackStatus: 'suspended' }, true);
        }
      };
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, Math.max(0, configRef.current.playbackVolume));

      // Gentle soft limiter prevents digital clipping on loud peaks
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      gain.connect(limiter);
      limiter.connect(analyser);
      analyser.connect(ctx.destination);

      outputCtxRef.current = ctx;
      outputAnalyserRef.current = analyser;
      outputGainRef.current = gain;
      nextStartTimeRef.current = ctx.currentTime;
    }
    if (outputCtxRef.current.state === 'suspended') {
      try {
        await outputCtxRef.current.resume();
      } catch {
        updateDiag(
          {
            playbackStatus: 'suspended',
            lastError: 'Browser paused audio output. Tap Resume audio to hear replies.',
          },
          true
        );
      }
    }
    flushDiagnostics(true);
    return outputCtxRef.current;
  }, [flushDiagnostics, updateDiag]);

  const resumePlayback = useCallback(async () => {
    try {
      const ctx = await ensureOutputAudio();
      if (ctx.state === 'running') {
        setSessionNotice(null);
        updateDiag(
          {
            playbackStatus: activeSourcesRef.current.size > 0 ? 'playing' : 'idle',
            lastError: null,
          },
          true
        );
      } else {
        updateDiag(
          {
            playbackStatus: 'suspended',
            lastError: 'Audio output is still suspended. Click anywhere on the page and try again.',
          },
          true
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to resume audio playback.';
      updateDiag({ playbackStatus: 'error', lastError: message }, true);
    }
  }, [ensureOutputAudio, updateDiag]);

  const playPcmChunk = useCallback(
    (base64: string) => {
      const ctx = outputCtxRef.current;
      const gain = outputGainRef.current;
      if (!ctx || !gain || ctx.state === 'closed') {
        updateDiag(
          {
            playbackStatus: 'error',
            lastError: 'Audio output context is unavailable.',
          },
          true
        );
        return;
      }

      if (ctx.state === 'suspended') {
        void ctx.resume().then(() => {
          flushDiagnostics(true);
          if (ctx.state !== 'running') {
            updateDiag(
              {
                playbackStatus: 'suspended',
                lastError: 'Browser blocked audio playback. Tap Resume audio.',
              },
              true
            );
            setSessionNotice(
              'Audio playback is paused by your browser. Tap Resume audio to hear NOVA.'
            );
          }
        }).catch(() => {
          updateDiag(
            {
              playbackStatus: 'suspended',
              lastError: 'Browser blocked audio playback. Tap Resume audio.',
            },
            true
          );
        });
      }

      let pcm: Int16Array;
      try {
        pcm = base64ToInt16(base64);
      } catch {
        updateDiag(
          {
            playbackStatus: 'error',
            lastError: 'Received malformed audio chunk from server.',
          },
          true
        );
        return;
      }
      if (pcm.length === 0) return;

      try {
        const floatSamples = int16ToFloat32(pcm);
        const buffer = ctx.createBuffer(1, floatSamples.length, OUTPUT_SAMPLE_RATE);
        buffer.getChannelData(0).set(floatSamples);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
        nextStartTimeRef.current = startAt + buffer.duration;

        currentTurnAudioChunksRef.current += 1;
        activeSourcesRef.current.add(source);
        clearProcessingWatchdog();

        if (statusRef.current !== 'speaking') {
          clearInterruptTimer();
          setStatusSynced('speaking');
        }
        updateDiag(
          {
            playbackStatus: ctx.state === 'suspended' ? 'suspended' : 'playing',
            lastResponseReceived: formatTimestampShort(Date.now()),
          },
          false
        );
        startOutputMeter();

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          try {
            source.disconnect();
          } catch {
            // Ignore
          }
          if (activeSourcesRef.current.size === 0 && activeSessionRef.current) {
            outputAudioLevelRef.current = 0;
            if (statusRef.current === 'speaking') {
              audioLevelRef.current = 0;
              // Failsafe: if turnComplete was missed/delayed, always return cleanly to listening
              scheduleReturnToListening(false);
            }
          }
        };

        source.start(startAt);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Audio playback error.';
        updateDiag({ playbackStatus: 'error', lastError: message }, true);
        if (activeSourcesRef.current.size === 0 && statusRef.current === 'speaking') {
          setStatusSynced('listening');
        }
      }
    },
    [
      clearInterruptTimer,
      clearProcessingWatchdog,
      flushDiagnostics,
      scheduleReturnToListening,
      setStatusSynced,
      startOutputMeter,
      updateDiag,
    ]
  );

  const teardownInputNodesOnly = useCallback(() => {
    captureReadyRef.current = false;
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      workletNodeRef.current = null;
    }
    if (workletUrlRef.current) {
      try {
        URL.revokeObjectURL(workletUrlRef.current);
      } catch {
        // Ignore
      }
      workletUrlRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (inputSilentGainRef.current) {
      try {
        inputSilentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputSilentGainRef.current = null;
    }
    if (inputSourceRef.current) {
      try {
        inputSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputSourceRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.onmute = null;
          track.onunmute = null;
          track.stop();
        } catch {
          // Ignore
        }
      }
      micStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.onstatechange = null;
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    inputAudioLevelRef.current = 0;
  }, []);

  const teardownAudioNodes = useCallback(() => {
    stopOutputMeter();
    stopPlaybackQueue();
    clearInterruptTimer();
    clearProcessingWatchdog();
    teardownInputNodesOnly();

    if (outputCtxRef.current) {
      outputCtxRef.current.onstatechange = null;
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
      outputAnalyserRef.current = null;
      outputGainRef.current = null;
    }
    audioLevelRef.current = 0;
    outputAudioLevelRef.current = 0;
  }, [clearInterruptTimer, clearProcessingWatchdog, stopOutputMeter, stopPlaybackQueue, teardownInputNodesOnly]);

  const closeSocketOnly = useCallback((sendStop: boolean) => {
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (sendStop && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close(1000, sendStop ? 'Client ended session' : 'Replacing socket');
      } catch {
        // Ignore
      }
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const processCapturedFrame = useCallback(
    (channelData: Float32Array, sourceSampleRate: number) => {
      if (!activeSessionRef.current) return;

      if (mutedRef.current) {
        inputAudioLevelRef.current *= 0.7;
        if (statusRef.current === 'listening') {
          audioLevelRef.current = inputAudioLevelRef.current;
        }
        if (diagRef.current.inputSpeechDetected || diagRef.current.inputAudioLevel > 0.01) {
          updateDiag({ inputAudioLevel: 0, inputSpeechDetected: false }, false);
        }
        return;
      }

      // Compute real RMS amplitude in ALL active states (so Diagnostics & barge-in show real mic input)
      const rms = computeRmsLevel(channelData);
      const smoothed = inputAudioLevelRef.current * 0.5 + rms * 0.5;
      inputAudioLevelRef.current = smoothed;
      if (statusRef.current === 'listening' || statusRef.current === 'interrupted') {
        audioLevelRef.current = smoothed;
      }

      const now = Date.now();
      const detectedNow = isVoiceActivityDetected(rms);
      if (detectedNow) {
        speechHoldUntilRef.current = now + 400;
      }
      const speechActive = detectedNow || now < speechHoldUntilRef.current;

      diagRef.current.inputAudioLevel = Number(smoothed.toFixed(3));
      diagRef.current.inputSpeechDetected = speechActive;

      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        flushDiagnostics(false);
        return;
      }

      const downsampled = downsampleFloat32(
        channelData,
        sourceSampleRate,
        TARGET_INPUT_SAMPLE_RATE
      );
      if (downsampled.length === 0) return;

      const pcm = float32ToInt16Pcm(downsampled);
      const base64 = int16ToBase64(pcm);
      try {
        ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        diagRef.current.chunksSent += 1;
        diagRef.current.bytesSent += pcm.byteLength;
        flushDiagnostics(false);
      } catch {
        // Transient socket send race during close
      }
    },
    [flushDiagnostics, updateDiag]
  );

  const openMicrophoneCapture = useCallback(
    async (expectedGen?: number) => {
      // Reuse existing capture ONLY if track is live, context is healthy, AND capture node is active
      if (micStreamRef.current && inputCtxRef.current && captureReadyRef.current) {
        const hasLiveTrack = micStreamRef.current
          .getAudioTracks()
          .some((t) => t.readyState === 'live');
        if (hasLiveTrack && inputCtxRef.current.state !== 'closed') {
          if (inputCtxRef.current.state === 'suspended') {
            await inputCtxRef.current.resume().catch(() => {});
          }
          if (inputCtxRef.current.state === 'running') {
            flushDiagnostics(true);
            return micStreamRef.current;
          }
        }
      }

      teardownInputNodesOnly();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw Object.assign(
          new Error('Microphone access is not available in this browser or context.'),
          { code: 'MIC_UNSUPPORTED' }
        );
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      };
      if (configRef.current.selectedMicId) {
        audioConstraints.deviceId = { ideal: configRef.current.selectedMicId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });

      // Abort cleanly if user ended/restarted session while permission prompt was open
      if (expectedGen !== undefined && expectedGen !== sessionGenRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return null;
      }

      micStreamRef.current = stream;
      micPermissionRef.current = 'granted';
      setMicPermission('granted');
      void refreshDevices();

      const track = stream.getAudioTracks()[0];
      if (!track) {
        for (const t of stream.getTracks()) t.stop();
        micStreamRef.current = null;
        throw Object.assign(new Error('Selected microphone returned no audio track.'), {
          code: 'NO_MIC',
        });
      }

      track.enabled = !mutedRef.current;

      // Real-time detection when microphone is unplugged, revoked, or stopped by OS
      track.onended = () => {
        if (micStreamRef.current !== stream || intentionalCloseRef.current) return;
        captureReadyRef.current = false;
        const msg =
          'Your microphone stopped unexpectedly or was disconnected. Tap Restart mic to resume speaking.';
        updateDiag(
          {
            micStreamStatus: 'ended',
            inputAudioLevel: 0,
            inputSpeechDetected: false,
            lastError: msg,
          },
          true
        );
        setSessionNotice(msg);
      };
      track.onmute = () => {
        if (micStreamRef.current !== stream || intentionalCloseRef.current) return;
        updateDiag({ micStreamStatus: 'muted', inputSpeechDetected: false }, true);
      };
      track.onunmute = () => {
        if (micStreamRef.current !== stream || intentionalCloseRef.current) return;
        updateDiag(
          {
            micStreamStatus: mutedRef.current ? 'muted' : 'active',
            lastError: null,
          },
          true
        );
      };

      const inputCtx = new AudioContext();
      inputCtx.onstatechange = () => flushDiagnostics(true);
      inputCtxRef.current = inputCtx;
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume().catch(() => {});
      }

      const source = inputCtx.createMediaStreamSource(stream);
      inputSourceRef.current = source;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      inputSilentGainRef.current = silentGain;

      // Prefer off-main-thread AudioWorkletNode for reliable continuous streaming
      let engine: 'worklet' | 'script-processor' = 'script-processor';
      if (typeof AudioWorkletNode !== 'undefined' && inputCtx.audioWorklet) {
        try {
          const blob = new Blob([CAPTURE_WORKLET_CODE], { type: 'application/javascript' });
          const url = URL.createObjectURL(blob);
          workletUrlRef.current = url;
          await inputCtx.audioWorklet.addModule(url);

          if (expectedGen !== undefined && expectedGen !== sessionGenRef.current) {
            teardownInputNodesOnly();
            return null;
          }

          const workletNode = new AudioWorkletNode(inputCtx, 'nova-pcm-capture', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
          });
          workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
            if (ev.data && ev.data.length > 0) {
              processCapturedFrame(ev.data, inputCtx.sampleRate);
            }
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(inputCtx.destination);
          workletNodeRef.current = workletNode;
          engine = 'worklet';
        } catch {
          // Clean fallback to ScriptProcessorNode if worklet fails (e.g. strict CSP)
          if (workletUrlRef.current) {
            URL.revokeObjectURL(workletUrlRef.current);
            workletUrlRef.current = null;
          }
          engine = 'script-processor';
        }
      }

      if (engine === 'script-processor') {
        const processor = inputCtx.createScriptProcessor(2048, 1, 1);
        processor.onaudioprocess = (event) => {
          const channelData = event.inputBuffer.getChannelData(0);
          processCapturedFrame(channelData, inputCtx.sampleRate);
        };
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);
        processorRef.current = processor;
      }

      captureReadyRef.current = true;
      updateDiag(
        {
          micStreamStatus: mutedRef.current ? 'muted' : 'active',
          micTrackLabel: track.label || 'Default microphone',
          captureEngine: engine,
          inputSampleRate: inputCtx.sampleRate,
          inputAudioCtxState: inputCtx.state,
          lastError: null,
        },
        true
      );

      return stream;
    },
    [flushDiagnostics, processCapturedFrame, refreshDevices, teardownInputNodesOnly, updateDiag]
  );

  const startConversationRef = useRef<() => Promise<void>>(async () => {});

  const restartMicrophone = useCallback(async () => {
    if (!activeSessionRef.current) {
      await startConversationRef.current();
      return;
    }
    const myGen = sessionGenRef.current;
    try {
      setSessionNotice(null);
      await openMicrophoneCapture(myGen);
      if (myGen === sessionGenRef.current && statusRef.current === 'error') {
        setError(null);
        setStatusSynced(wsRef.current?.readyState === WebSocket.OPEN ? 'listening' : 'connecting');
      }
    } catch (err) {
      const domErr = err as { name?: string; message?: string };
      const message =
        domErr?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow access in browser settings and retry.'
          : domErr?.message || 'Unable to restart microphone.';
      updateDiag({ micStreamStatus: 'error', lastError: message }, true);
      setSessionNotice(message);
    }
  }, [openMicrophoneCapture, setStatusSynced, updateDiag]);

  const openWebSocketRef = useRef<(isReconnect: boolean) => void>(() => {});

  const scheduleReconnect = useCallback(
    (reasonMessage?: string) => {
      if (intentionalCloseRef.current || !activeSessionRef.current) return;
      clearProcessingWatchdog();

      if (reconnectCountRef.current >= MAX_RECONNECT_ATTEMPTS) {
        const msg =
          reasonMessage ||
          'Lost connection to NOVA Live Voice after multiple attempts. Tap Retry connection or continue with text chat.';
        updateDiag({ geminiStatus: 'disconnected', lastError: msg, playbackStatus: 'idle' }, true);
        setStatusSynced('disconnected');
        setError({
          code: 'DISCONNECTED',
          message: msg,
          recoverable: true,
        });
        return;
      }

      const attempt = reconnectCountRef.current;
      reconnectCountRef.current = attempt + 1;
      setReconnectAttempt(reconnectCountRef.current);
      setStatusSynced('reconnecting');
      setError(null);

      const delay = getReconnectDelayMs(attempt);
      clearReconnectTimer();
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!intentionalCloseRef.current && activeSessionRef.current) {
          void openMicrophoneCapture(sessionGenRef.current)
            .catch(() => {})
            .finally(() => {
              if (!intentionalCloseRef.current && activeSessionRef.current) {
                openWebSocketRef.current(true);
              }
            });
        }
      }, delay);
    },
    [clearProcessingWatchdog, clearReconnectTimer, openMicrophoneCapture, setStatusSynced, updateDiag]
  );

  const openWebSocket = useCallback(
    (isReconnect: boolean) => {
      // Do NOT send { type: 'stop' } when replacing a socket during reconnect
      closeSocketOnly(false);

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/live`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws || intentionalCloseRef.current) return;
        const cfg = configRef.current;
        ws.send(
          JSON.stringify({
            type: 'start',
            mode: cfg.mode,
            responseStyle: cfg.responseStyle,
            customInstructions: cfg.customInstructions,
            voiceName: cfg.voiceName,
            autoDetectLanguage: cfg.autoDetectLanguage,
            preferredLanguage: cfg.preferredLanguage,
            multilingualMode: cfg.multilingualMode,
            speakingPace: cfg.speakingPace,
            pauseToleranceMs: cfg.pauseToleranceMs,
            historySummary: cfg.getHistorySummary(),
            resumeHandle: isReconnect ? resumeHandleRef.current ?? undefined : undefined,
          })
        );
        if (!isReconnect) {
          setStatusSynced('connecting');
        }
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws || intentionalCloseRef.current) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'diagnostics') {
          updateDiag(
            {
              selectedModel:
                typeof msg.model === 'string' ? msg.model : diagRef.current.selectedModel,
              serverChunksReceived:
                typeof msg.audioChunksReceived === 'number'
                  ? msg.audioChunksReceived
                  : diagRef.current.serverChunksReceived,
              serverBytesReceived:
                typeof msg.audioBytesReceived === 'number'
                  ? msg.audioBytesReceived
                  : diagRef.current.serverBytesReceived,
              droppedBeforeReady:
                typeof msg.droppedAudioBeforeReady === 'number'
                  ? msg.droppedAudioBeforeReady
                  : diagRef.current.droppedBeforeReady,
              lastMessageReceived:
                typeof msg.lastServerEvent === 'string' && msg.lastServerEvent !== 'none'
                  ? `${msg.lastServerEvent} (${formatTimestampShort(Date.now())})`
                  : diagRef.current.lastMessageReceived,
              lastResponseReceived:
                typeof msg.lastResponseAt === 'number'
                  ? formatTimestampShort(msg.lastResponseAt)
                  : diagRef.current.lastResponseReceived,
            },
            true
          );
          return;
        }

        // Update lastMessageReceived on real server messages
        if (typeof type === 'string') {
          diagRef.current.lastMessageReceived = `${type} (${formatTimestampShort(Date.now())})`;
        }

        if (type === 'ready') {
          reconnectCountRef.current = 0;
          setReconnectAttempt(0);
          setError(null);
          if (typeof msg.model === 'string') {
            setActiveModel(msg.model);
            diagRef.current.selectedModel = msg.model;
          }
          // Only clear notice if mic isn't currently ended/error
          if (diagRef.current.micStreamStatus !== 'ended' && diagRef.current.micStreamStatus !== 'error') {
            setSessionNotice(null);
          }
          setStatusSynced('listening');
        } else if (type === 'modelFallback') {
          if (typeof msg.toModel === 'string') {
            setActiveModel(msg.toModel);
            updateDiag({ selectedModel: msg.toModel }, true);
          }
          if (typeof msg.reason === 'string') {
            setSessionNotice(msg.reason);
          }
        } else if (type === 'sessionResumption' && typeof msg.handle === 'string') {
          resumeHandleRef.current = msg.handle;
        } else if (type === 'interimInputTranscript' && typeof msg.text === 'string') {
          ignoreCurrentTurnAudioRef.current = false;
          userTurnInterimRef.current = msg.text;
          const combined =
            `${userTurnFinalRef.current}${userTurnFinalRef.current ? ' ' : ''}${msg.text}`.trim();
          setUserTranscript(combined);
          const lang = detectLikelyLanguage(combined);
          if (lang) {
            detectedLangRef.current = lang;
            setDetectedLanguage(lang);
          }
          if (statusRef.current === 'processing') {
            clearProcessingWatchdog();
            setStatusSynced('listening');
          }
          flushDiagnostics(false);
        } else if (type === 'inputTranscript' && typeof msg.text === 'string') {
          ignoreCurrentTurnAudioRef.current = false;
          const piece = msg.text.trim();
          if (piece) {
            userTurnFinalRef.current = userTurnFinalRef.current
              ? `${userTurnFinalRef.current} ${piece}`
              : piece;
            userTurnInterimRef.current = '';
            setUserTranscript(userTurnFinalRef.current);
            const lang = detectLikelyLanguage(userTurnFinalRef.current);
            if (lang) {
              detectedLangRef.current = lang;
              setDetectedLanguage(lang);
            }
            if (statusRef.current === 'listening' && activeSourcesRef.current.size === 0) {
              setStatusSynced('processing');
              armProcessingWatchdog();
            }
          }
          flushDiagnostics(true);
        } else if (type === 'outputTranscript' && typeof msg.text === 'string') {
          if (!ignoreCurrentTurnAudioRef.current) {
            clearProcessingWatchdog();
            assistantTurnRef.current += msg.text;
            const trimmed = assistantTurnRef.current.trim();
            setAssistantTranscript(trimmed);
            diagRef.current.lastResponseReceived = formatTimestampShort(Date.now());
            const lang = detectLikelyLanguage(trimmed);
            if (lang && lang !== 'English') {
              detectedLangRef.current = lang;
              setDetectedLanguage(lang);
            }
            flushDiagnostics(false);
          }
        } else if (type === 'audio' && typeof msg.data === 'string') {
          if (!ignoreCurrentTurnAudioRef.current) {
            playPcmChunk(msg.data);
          }
        } else if (type === 'interactionStatus') {
          if (msg.status === 'in_progress' && activeSourcesRef.current.size === 0) {
            ignoreCurrentTurnAudioRef.current = false;
            setStatusSynced('processing');
            armProcessingWatchdog();
          } else if (msg.status === 'idle' && activeSourcesRef.current.size === 0) {
            ignoreCurrentTurnAudioRef.current = false;
            scheduleReturnToListening(false);
          }
        } else if (type === 'interrupted') {
          clearProcessingWatchdog();
          ignoreCurrentTurnAudioRef.current = false;
          stopPlaybackQueue();
          commitPendingTurn();
          setAssistantTranscript('');
          flashInterruptedState();
        } else if (type === 'turnComplete') {
          ignoreCurrentTurnAudioRef.current = false;
          const serverHadAudio = typeof msg.hadAudio === 'boolean' ? msg.hadAudio : undefined;
          scheduleReturnToListening(true, serverHadAudio);
        } else if (type === 'goAway') {
          const left = typeof msg.timeLeft === 'string' && msg.timeLeft ? ` (${msg.timeLeft})` : '';
          setSessionNotice(`Refreshing voice session automatically${left}…`);
          commitPendingTurn();
          scheduleReconnect('Refreshing your voice session…');
        } else if (type === 'error') {
          clearProcessingWatchdog();
          const code = typeof msg.code === 'string' ? msg.code : 'LIVE_ERROR';
          const message =
            typeof msg.error === 'string'
              ? msg.error
              : 'Live voice encountered a connection issue.';
          const recoverable = Boolean(msg.recoverable) && !isNonRecoverableVoiceError(code);
          updateDiag({ lastError: message, geminiStatus: 'error' }, true);

          if (!recoverable) {
            setStatusSynced('error');
            setError({ code, message, recoverable: false });
          } else {
            scheduleReconnect(message);
          }
        } else if (type === 'closed') {
          clearProcessingWatchdog();
          const recoverable = Boolean(msg.recoverable);
          if (recoverable) {
            scheduleReconnect('Voice session closed unexpectedly. Reconnecting…');
          } else if (statusRef.current !== 'error') {
            const msgText =
              (typeof msg.reason === 'string' && msg.reason) ||
              'Voice session disconnected. Tap Retry connection to continue.';
            updateDiag({ lastError: msgText, geminiStatus: 'disconnected' }, true);
            setStatusSynced('disconnected');
            setError({
              code: 'DISCONNECTED',
              message: msgText,
              recoverable: true,
            });
          }
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws || intentionalCloseRef.current) return;
        updateDiag({ lastError: 'WebSocket network interruption detected.' }, true);
        scheduleReconnect('Network interruption detected. Reconnecting…');
      };

      ws.onclose = () => {
        if (wsRef.current !== ws || intentionalCloseRef.current) return;
        wsRef.current = null;
        if (activeSessionRef.current && statusRef.current !== 'error' && statusRef.current !== 'disconnected') {
          scheduleReconnect('Connection dropped. Reconnecting…');
        }
      };
    },
    [
      armProcessingWatchdog,
      clearProcessingWatchdog,
      closeSocketOnly,
      commitPendingTurn,
      flashInterruptedState,
      flushDiagnostics,
      playPcmChunk,
      scheduleReconnect,
      scheduleReturnToListening,
      setStatusSynced,
      stopPlaybackQueue,
      updateDiag,
    ]
  );

  useEffect(() => {
    openWebSocketRef.current = openWebSocket;
  }, [openWebSocket]);

  const startConversation = useCallback(async () => {
    if (connectLockRef.current) return;
    if (
      activeSessionRef.current &&
      statusRef.current !== 'error' &&
      statusRef.current !== 'disconnected' &&
      statusRef.current !== 'idle'
    ) {
      return;
    }

    connectLockRef.current = true;
    sessionGenRef.current += 1;
    const myGen = sessionGenRef.current;

    intentionalCloseRef.current = false;
    activeSessionRef.current = true;
    reconnectCountRef.current = 0;
    resumeHandleRef.current = null;
    sessionStartMsRef.current = null;
    speechHoldUntilRef.current = 0;

    diagRef.current = {
      ...createInitialDiagnostics(),
      micPermission: micPermissionRef.current,
      geminiStatus: 'connecting',
      selectedModel: activeModel,
    };
    flushDiagnostics(true);

    setElapsedSeconds(0);
    setReconnectAttempt(0);
    setError(null);
    setSessionNotice(null);
    setDetectedLanguage(null);
    detectedLangRef.current = null;
    setUserTranscript('');
    setAssistantTranscript('');
    userTurnFinalRef.current = '';
    userTurnInterimRef.current = '';
    assistantTurnRef.current = '';
    currentTurnAudioChunksRef.current = 0;
    ignoreCurrentTurnAudioRef.current = false;
    setStatusSynced('connecting');

    try {
      await ensureOutputAudio();
      if (myGen !== sessionGenRef.current || intentionalCloseRef.current) return;
      const stream = await openMicrophoneCapture(myGen);
      if (!stream || myGen !== sessionGenRef.current || intentionalCloseRef.current) return;
      openWebSocket(false);
    } catch (err) {
      if (myGen !== sessionGenRef.current) return;
      activeSessionRef.current = false;
      teardownAudioNodes();
      const domErr = err as { name?: string; code?: string; message?: string };
      let code = domErr?.code ?? 'MIC_ERROR';
      let message =
        domErr?.message || 'Unable to access your microphone. Please check browser permissions.';

      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        code = 'MIC_DENIED';
        micPermissionRef.current = 'denied';
        setMicPermission('denied');
        message =
          'Microphone permission was denied. Allow microphone access in your browser site settings and tap Retry.';
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        code = 'NO_MIC';
        message = 'No microphone was detected on this device. Connect a microphone and try again.';
      } else if (domErr?.name === 'NotReadableError') {
        code = 'MIC_BUSY';
        message =
          'Your microphone is currently in use by another app. Close the other app and tap Retry.';
      }

      updateDiag(
        {
          micStreamStatus: 'error',
          geminiStatus: 'error',
          playbackStatus: 'idle',
          lastError: message,
        },
        true
      );
      setStatusSynced('error');
      setError({ code, message, recoverable: !isNonRecoverableVoiceError(code) });
    } finally {
      connectLockRef.current = false;
    }
  }, [
    activeModel,
    ensureOutputAudio,
    flushDiagnostics,
    openMicrophoneCapture,
    openWebSocket,
    setStatusSynced,
    teardownAudioNodes,
    updateDiag,
  ]);

  useEffect(() => {
    startConversationRef.current = startConversation;
  }, [startConversation]);

  const endConversation = useCallback(() => {
    intentionalCloseRef.current = true;
    activeSessionRef.current = false;
    sessionGenRef.current += 1;
    clearReconnectTimer();
    clearProcessingWatchdog();
    commitPendingTurn();
    closeSocketOnly(true);
    teardownAudioNodes();
    resumeHandleRef.current = null;
    sessionStartMsRef.current = null;
    setElapsedSeconds(0);
    setIsMuted(false);
    mutedRef.current = false;
    setError(null);
    setSessionNotice(null);
    setDetectedLanguage(null);
    detectedLangRef.current = null;
    setReconnectAttempt(0);
    setUserTranscript('');
    setAssistantTranscript('');
    diagRef.current = {
      ...createInitialDiagnostics(),
      micPermission: micPermissionRef.current,
      selectedModel: activeModel,
    };
    flushDiagnostics(true);
    setStatusSynced('idle');
  }, [
    activeModel,
    clearProcessingWatchdog,
    clearReconnectTimer,
    closeSocketOnly,
    commitPendingTurn,
    flushDiagnostics,
    setStatusSynced,
    teardownAudioNodes,
  ]);

  const retryConnection = useCallback(() => {
    endConversation();
    window.setTimeout(() => {
      void startConversation();
    }, 80);
  }, [endConversation, startConversation]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setIsMuted(next);
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getAudioTracks()) {
        track.enabled = !next;
      }
    }
    if (next) {
      inputAudioLevelRef.current = 0;
      if (statusRef.current === 'listening') {
        audioLevelRef.current = 0;
      }
      // Inform Gemini Live cleanly that user audio stream paused
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'audioStreamEnd' }));
        } catch {
          // Ignore
        }
      }
      updateDiag(
        {
          micStreamStatus: 'muted',
          inputAudioLevel: 0,
          inputSpeechDetected: false,
        },
        true
      );
    } else if (micStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live')) {
      updateDiag({ micStreamStatus: 'active' }, true);
    }
  }, [updateDiag]);

  const stopSpeaking = useCallback(() => {
    clearProcessingWatchdog();
    ignoreCurrentTurnAudioRef.current = true;
    stopPlaybackQueue();
    commitPendingTurn();
    setAssistantTranscript('');
    if (activeSessionRef.current) {
      flashInterruptedState();
    }
  }, [clearProcessingWatchdog, commitPendingTurn, flashInterruptedState, stopPlaybackQueue]);

  // Mid-session context update when language, pace, mode, or style changes (no restart required)
  useEffect(() => {
    const ws = wsRef.current;
    if (activeSessionRef.current && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(
          JSON.stringify({
            type: 'updateContext',
            mode: config.mode,
            responseStyle: config.responseStyle,
            customInstructions: config.customInstructions,
            autoDetectLanguage: config.autoDetectLanguage,
            preferredLanguage: config.preferredLanguage,
            multilingualMode: config.multilingualMode,
            speakingPace: config.speakingPace,
          })
        );
      } catch {
        // Ignore
      }
    }
  }, [
    config.mode,
    config.responseStyle,
    config.customInstructions,
    config.autoDetectLanguage,
    config.preferredLanguage,
    config.multilingualMode,
    config.speakingPace,
  ]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      activeSessionRef.current = false;
      sessionGenRef.current += 1;
      if (diagEmitTimerRef.current !== null) {
        window.clearTimeout(diagEmitTimerRef.current);
      }
      clearReconnectTimer();
      clearProcessingWatchdog();
      closeSocketOnly(true);
      teardownAudioNodes();
    };
  }, [clearProcessingWatchdog, clearReconnectTimer, closeSocketOnly, teardownAudioNodes]);

  const isActive = status !== 'idle';

  return {
    status,
    isActive,
    isMuted,
    userTranscript,
    assistantTranscript,
    error,
    reconnectAttempt,
    activeModel,
    detectedLanguage,
    elapsedSeconds,
    sessionNotice,
    availableMics,
    micPermission,
    diagnostics,
    audioLevelRef,
    inputAudioLevelRef,
    outputAudioLevelRef,
    refreshDevices,
    startConversation,
    endConversation,
    retryConnection,
    restartMicrophone,
    resumePlayback,
    toggleMute,
    stopSpeaking,
  };
}
