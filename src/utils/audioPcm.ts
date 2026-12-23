export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Downsample Float32 PCM samples from an arbitrary hardware AudioContext sample rate
 * (e.g. 48000 Hz or 44100 Hz) to 16000 Hz using box-averaged decimation to avoid aliasing.
 */
export function downsampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (input.length === 0 || sourceRate <= 0 || targetRate <= 0) {
    return new Float32Array(0);
  }
  if (Math.abs(sourceRate - targetRate) < 1) {
    return input;
  }
  if (targetRate > sourceRate) {
    // Linear upsample fallback (rare)
    const ratio = sourceRate / targetRate;
    const outLength = Math.floor(input.length / ratio);
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[idx] ?? 0;
      const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  const ratio = sourceRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  const out = new Float32Array(outLength);

  let offsetBuffer = 0;
  for (let i = 0; i < outLength; i++) {
    const nextOffsetBuffer = Math.round((i + 1) * ratio);
    let sum = 0;
    let count = 0;
    for (let j = offsetBuffer; j < nextOffsetBuffer && j < input.length; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : 0;
    offsetBuffer = nextOffsetBuffer;
  }

  return out;
}

export function float32ToInt16Pcm(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = clamp(samples[i], -1, 1);
    pcm[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return pcm;
}

export function int16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = pcm[i] / 0x8000;
  }
  return out;
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToInt16(base64: string): Int16Array {
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    const buf = Buffer.from(base64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const pcm = new Int16Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    pcm[i] = view.getInt16(i * 2, true); // little-endian
  }
  return pcm;
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Amplify quiet mic levels slightly and clamp cleanly to [0, 1]
  return clamp(rms * 3.8, 0, 1);
}

export function buildHistorySummaryForVoice(
  messages: Array<{ role: 'user' | 'assistant'; content: string; error?: boolean }>,
  maxChars = 3600
): string {
  const valid = messages.filter((m) => !m.error && m.content.trim());
  if (valid.length === 0) return '';
  const recent = valid.slice(-10);
  const lines = recent.map((m) => {
    const speaker = m.role === 'user' ? 'User' : 'NOVA';
    const compact = m.content.replace(/\s+/g, ' ').trim().slice(0, 600);
    return `${speaker}: ${compact}`;
  });
  const joined = lines.join('\n');
  return joined.length <= maxChars ? joined : joined.slice(joined.length - maxChars);
}

export function getReconnectDelayMs(attempt: number): number {
  const base = 700;
  return Math.min(4000, Math.round(base * Math.pow(1.7, Math.max(0, attempt))));
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Lightweight Unicode-script + conversational cue heuristic to display the active
 * spoken/transcribed language badge in real time without blocking Gemini Live.
 */
export function detectLikelyLanguage(text: string): string | null {
  const sample = text.trim();
  if (!sample) return null;

  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return /[a-zA-Z]{2,}/.test(sample) ? 'Telugu · English' : 'Telugu';
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return /[a-zA-Z]{2,}/.test(sample) ? 'Tamil · English' : 'Tamil';
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    return /[a-zA-Z]{2,}/.test(sample) ? 'Kannada · English' : 'Kannada';
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return /[a-zA-Z]{2,}/.test(sample) ? 'Malayalam · English' : 'Malayalam';
  }
  if (/[\u0980-\u09FF]/.test(sample)) return 'Bengali';
  if (/[\u0A80-\u0AFF]/.test(sample)) return 'Gujarati';
  if (/[\u0900-\u097F]/.test(sample)) {
    return /[a-zA-Z]{2,}/.test(sample) ? 'Hindi · English' : 'Hindi';
  }
  if (/[\u3040-\u30FF]/.test(sample)) return 'Japanese';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(sample)) return 'Korean';
  if (/[\u4E00-\u9FFF]/.test(sample)) return 'Japanese';

  const lower = sample.toLowerCase();
  if (
    /\b(avutundi|cheppu|cheyyi|cheyyagalava|namaskaram|bagunnara|eeroju|meeru|nuvvu|enti|ela|oka|nenu)\b/.test(
      lower
    )
  ) {
    return 'Telugu · English';
  }
  if (/\b(kaise|kya|batao|namaste|samjhao|aaj|mera|aap|hain|nahi|shukriya)\b/.test(lower)) {
    return 'Hindi · English';
  }
  if (/[¿¡ñáéíóú]|\b(hola|gracias|buenos|por favor|cómo)\b/.test(lower)) return 'Spanish';
  if (/[çœæàâèéêëîïôùû]|\b(bonjour|merci|comment|s'il vous)\b/.test(lower)) return 'French';
  if (/[äöüß]|\b(hallo|danke|bitte|wie geht|guten)\b/.test(lower)) return 'German';

  return 'English';
}

export const SPEECH_ACTIVITY_RMS_THRESHOLD = 0.06;

/**
 * Pure check indicating whether captured microphone RMS energy represents
 * active audio input rather than idle silence / dead mic track.
 */
export function isVoiceActivityDetected(
  normalizedRms: number,
  threshold = SPEECH_ACTIVITY_RMS_THRESHOLD
): boolean {
  if (!Number.isFinite(normalizedRms) || normalizedRms <= 0) return false;
  return normalizedRms >= threshold;
}

/**
 * Pure check for Gemini Live turn completion: surfaces honest warning state
 * when text arrived without any playable audio chunks.
 */
export function evaluateTurnAudioOutcome(
  outputText: string,
  audioChunksReceived: number,
  serverHadAudio?: boolean
): 'audio_ok' | 'text_without_audio' | 'empty' {
  const hasText = outputText.trim().length > 0;
  const hasAudio = audioChunksReceived > 0 || serverHadAudio === true;
  if (hasAudio) return 'audio_ok';
  if (hasText) return 'text_without_audio';
  return 'empty';
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestampShort(timestampMs: number | null | undefined): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '—';
  try {
    return new Date(timestampMs).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function isNonRecoverableVoiceError(code: string): boolean {
  return (
    code === 'MISSING_API_KEY' ||
    code === 'API_KEY_INVALID' ||
    code === 'QUOTA_EXHAUSTED' ||
    code === 'FORBIDDEN_ORIGIN' ||
    code === 'MIC_DENIED' ||
    code === 'NO_MIC' ||
    code === 'MIC_UNSUPPORTED'
  );
}

