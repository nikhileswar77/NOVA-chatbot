import { GoogleGenAI } from '@google/genai';
import { toGeminiInteractionsInput, toOpenAiMessages } from './contextManager.ts';
import { PROVIDER_DEFINITIONS } from './healthStore.ts';
import type {
  ProviderAdapter,
  ProviderRequestPayload,
  ProviderStreamResult,
  ProviderTokenUsage,
} from './types.ts';

const DEFAULT_PROVIDER_TIMEOUT_MS = 28_000;

class HttpProviderError extends Error {
  status: number;
  retryAfter: string | null;

  constructor(message: string, status: number, retryAfter: string | null) {
    super(message);
    this.name = 'HttpProviderError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function sanitizeSecretLeak(text: string): string {
  return text
    .replace(/sk-or-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/AIza[A-Za-z0-9_-]{10,}/g, '[REDACTED_KEY]');
}

function parseOpenRouterErrorMessage(bodyText: string, status: number): string {
  const fallback = `OpenRouter HTTP ${status}`;
  if (!bodyText.trim()) return fallback;
  try {
    const json = JSON.parse(bodyText) as {
      error?: {
        message?: string;
        code?: number | string;
        metadata?: { raw?: string; provider_name?: string };
      };
    };
    const baseMsg = json.error?.message ?? '';
    const rawDetail =
      typeof json.error?.metadata?.raw === 'string' ? json.error.metadata.raw.trim() : '';
    const providerPrefix = json.error?.metadata?.provider_name
      ? `[${json.error.metadata.provider_name}] `
      : '';
    const combined =
      rawDetail && !baseMsg.includes(rawDetail)
        ? `${providerPrefix}${baseMsg} — ${rawDetail}`
        : `${providerPrefix}${baseMsg || fallback}`;
    return sanitizeSecretLeak(combined).slice(0, 420);
  } catch {
    return sanitizeSecretLeak(bodyText.trim()).slice(0, 320);
  }
}

async function readOpenAiSseStream(
  response: Response,
  onDelta: (text: string) => void,
  onStatus?: (status: 'thinking') => void
): Promise<ProviderStreamResult> {
  const body = response.body;
  if (!body) {
    throw new HttpProviderError('Empty response stream body.', 502, null);
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let emittedAny = false;
  let emittedThinking = false;
  let usage: ProviderTokenUsage | undefined;
  let modelUsed: string | undefined;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return;
    try {
      const parsed = JSON.parse(data) as {
        model?: string;
        error?: { message?: string; code?: number; metadata?: { raw?: string } };
        choices?: Array<{
          delta?: {
            content?: string;
            reasoning?: string;
            reasoning_content?: string;
          };
          message?: { content?: string };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };
      if (parsed.error?.message) {
        const detail =
          typeof parsed.error.metadata?.raw === 'string' && parsed.error.metadata.raw.trim()
            ? `${parsed.error.message} — ${parsed.error.metadata.raw.trim()}`
            : parsed.error.message;
        throw new HttpProviderError(
          sanitizeSecretLeak(detail),
          typeof parsed.error.code === 'number' ? parsed.error.code : 500,
          null
        );
      }
      if (parsed.model && !modelUsed) {
        modelUsed = parsed.model;
      }
      const delta = parsed.choices?.[0]?.delta;
      if (
        !emittedAny &&
        !emittedThinking &&
        (delta?.reasoning || delta?.reasoning_content)
      ) {
        emittedThinking = true;
        onStatus?.('thinking');
      }
      const deltaText = delta?.content ?? parsed.choices?.[0]?.message?.content;
      if (typeof deltaText === 'string' && deltaText.length > 0) {
        emittedAny = true;
        onDelta(deltaText);
      }
      if (parsed.usage) {
        usage = {
          promptTokens: parsed.usage.prompt_tokens ?? 0,
          completionTokens: parsed.usage.completion_tokens ?? 0,
          totalTokens: parsed.usage.total_tokens ?? 0,
        };
      }
    } catch (err) {
      if (err instanceof HttpProviderError) throw err;
      // Ignore malformed SSE fragment
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      processLine(rawLine);
    }
  }

  // Flush final line if stream closed without trailing newline
  if (buffer.trim()) {
    processLine(buffer);
  }

  if (!emittedAny) {
    throw new Error('empty response');
  }
  return { usage, modelUsed };
}

function createTimeoutController(
  externalSignal?: AbortSignal,
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/**
 * Primary adapter: Google Gemini (official @google/genai Interactions API).
 */
export function createGeminiAdapter(
  getClient: () => GoogleGenAI | null,
  model = PROVIDER_DEFINITIONS.gemini.defaultModel
): ProviderAdapter {
  return {
    id: 'gemini',
    getModel: () => model,
    isConfigured: () => Boolean(process.env.GEMINI_API_KEY?.trim() && getClient()),
    async streamChat(req: ProviderRequestPayload, onDelta, onStatus) {
      const ai = getClient();
      if (!ai) {
        throw new HttpProviderError('GEMINI_API_KEY is not configured.', 401, null);
      }

      const input = toGeminiInteractionsInput(req.messages);
      const stream = await ai.interactions.create({
        model,
        input: input as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: req.systemInstruction,
        generation_config: {
          thinking_level: req.thinkingLevel,
          max_output_tokens: req.maxOutputTokens,
        },
        store: false,
        stream: true,
      });

      let emittedAny = false;
      for await (const event of stream) {
        if (req.signal?.aborted) break;
        if (event.event_type === 'step.delta') {
          const delta = event.delta as { type?: string; text?: string };
          if (delta?.type === 'text' && delta.text) {
            emittedAny = true;
            onDelta(delta.text);
          } else if (delta?.type === 'thought') {
            onStatus?.('thinking');
          }
        }
      }

      if (!emittedAny && !req.signal?.aborted) {
        throw new Error('empty response');
      }
      return { modelUsed: model };
    },
  };
}

/**
 * Fallback 1 adapter: Groq OpenAI-compatible Chat Completions API.
 * Uses verified production model (default: llama-3.3-70b-versatile).
 */
export function createGroqAdapter(
  model = PROVIDER_DEFINITIONS.groq.defaultModel
): ProviderAdapter {
  return {
    id: 'groq',
    getModel: () => model,
    isConfigured: () => Boolean(process.env.GROQ_API_KEY?.trim()),
    async streamChat(req: ProviderRequestPayload, onDelta, onStatus) {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) {
        throw new HttpProviderError('GROQ_API_KEY is not configured.', 401, null);
      }

      const messages = toOpenAiMessages(req.messages, req.systemInstruction, false);
      const { signal, cleanup } = createTimeoutController(req.signal);
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          signal,
          body: JSON.stringify({
            model,
            messages,
            stream: true,
            stream_options: { include_usage: true },
            max_tokens: req.maxOutputTokens,
            temperature: 0.6,
          }),
        });

        if (!res.ok) {
          const bodyText = await res.text().catch(() => '');
          let msg = `Groq HTTP ${res.status}`;
          try {
            const json = JSON.parse(bodyText) as { error?: { message?: string } };
            if (json.error?.message) msg = json.error.message;
          } catch {
            if (bodyText) msg = bodyText.slice(0, 240);
          }
          throw new HttpProviderError(
            sanitizeSecretLeak(msg).slice(0, 420),
            res.status,
            res.headers.get('retry-after')
          );
        }

        return await readOpenAiSseStream(res, onDelta, onStatus);
      } finally {
        cleanup();
      }
    },
  };
}

/**
 * Fallback 2 adapter: OpenRouter OpenAI-compatible Chat Completions API.
 * Defaults to OpenRouter's free-tier router (`openrouter/free`) so it never
 * silently enables paid models.
 */
export function createOpenRouterAdapter(
  model = PROVIDER_DEFINITIONS.openrouter.defaultModel
): ProviderAdapter {
  return {
    id: 'openrouter',
    getModel: () => model,
    isConfigured: () => Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    async streamChat(req: ProviderRequestPayload, onDelta, onStatus) {
      const apiKey = process.env.OPENROUTER_API_KEY?.trim();
      if (!apiKey) {
        throw new HttpProviderError('OPENROUTER_API_KEY is not configured.', 401, null);
      }

      const messages = toOpenAiMessages(req.messages, req.systemInstruction, true);
      const { signal, cleanup } = createTimeoutController(req.signal, 35_000);
      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'NOVA AI',
        };
        if (process.env.APP_URL?.trim()) {
          headers['HTTP-Referer'] = process.env.APP_URL.trim();
        }

        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            model,
            messages,
            stream: true,
            max_tokens: req.maxOutputTokens,
            temperature: 0.6,
          }),
        });

        if (!res.ok) {
          const bodyText = await res.text().catch(() => '');
          const msg = parseOpenRouterErrorMessage(bodyText, res.status);
          throw new HttpProviderError(msg, res.status, res.headers.get('retry-after'));
        }

        return await readOpenAiSseStream(res, onDelta, onStatus);
      } finally {
        cleanup();
      }
    },
  };
}

/**
 * Groq Whisper Speech-to-Text fallback helper (used ONLY when Gemini Live
 * quota is exhausted and the user speaks in fallback voice mode).
 */
export async function transcribeAudioWithGroq(
  audioBase64: string,
  mimeType: string,
  languageHint?: string
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new HttpProviderError(
      'GROQ_API_KEY is not configured for Whisper speech-to-text fallback.',
      401,
      null
    );
  }

  const audioBytes = Buffer.from(audioBase64, 'base64');
  if (audioBytes.byteLength === 0 || audioBytes.byteLength > 10 * 1024 * 1024) {
    throw new HttpProviderError('Invalid audio payload size for transcription.', 400, null);
  }

  const ext = mimeType.includes('wav')
    ? 'wav'
    : mimeType.includes('mp4') || mimeType.includes('m4a')
      ? 'm4a'
      : mimeType.includes('ogg')
        ? 'ogg'
        : mimeType.includes('mpeg') || mimeType.includes('mp3')
          ? 'mp3'
          : 'webm';

  const form = new FormData();
  const model = PROVIDER_DEFINITIONS.groq.sttModel || 'whisper-large-v3-turbo';
  form.append('file', new Blob([audioBytes], { type: mimeType || 'audio/webm' }), `speech.${ext}`);
  form.append('model', model);
  if (languageHint && /^[a-z]{2}$/i.test(languageHint)) {
    form.append('language', languageHint.toLowerCase());
  }

  const { signal, cleanup } = createTimeoutController(undefined, 20_000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
      body: form,
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new HttpProviderError(
        bodyText.slice(0, 220) || `Groq Whisper HTTP ${res.status}`,
        res.status,
        res.headers.get('retry-after')
      );
    }
    const json = (await res.json()) as { text?: string };
    return { text: (json.text ?? '').trim(), model };
  } finally {
    cleanup();
  }
}
