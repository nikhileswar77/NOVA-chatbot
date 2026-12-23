import { DEFAULT_SETTINGS } from '../config/modes';
import type { Conversation, NovaSettings } from '../types/nova';
import { stripAttachmentsForPersistence } from './chatHelpers';

const CONVERSATIONS_KEY = 'nova_ai_conversations_v1';
const SETTINGS_KEY = 'nova_ai_settings_v1';

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((conv) => ({
      ...conv,
      messages: Array.isArray(conv.messages)
        ? conv.messages.map((m: Record<string, unknown>) => ({
            ...m,
            streaming: false,
          }))
        : [],
    })) as Conversation[];
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    const sanitized = conversations.slice(0, 100).map((conv) => ({
      ...conv,
      messages: conv.messages.map((m) => ({
        ...m,
        streaming: false,
        attachments: stripAttachmentsForPersistence(m.attachments),
      })),
    }));
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(sanitized));
  } catch {
    // Handle storage quota gracefully by dropping embedded attachment payloads
    try {
      const compact = conversations.slice(0, 60).map((conv) => ({
        ...conv,
        messages: conv.messages.map((m) => ({
          ...m,
          streaming: false,
          attachments: m.attachments?.map((a) => ({
            id: a.id,
            name: a.name,
            mimeType: a.mimeType,
            size: a.size,
            kind: a.kind,
          })),
        })),
      }));
      localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(compact));
    } catch {
      // Storage unavailable
    }
  }
}

export function clearStoredConversations(): void {
  try {
    localStorage.removeItem(CONVERSATIONS_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadSettings(): NovaSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<NovaSettings> & { liveLanguageMode?: string };
    const validPace =
      parsed.speakingPace === 'calm' ||
      parsed.speakingPace === 'brisk' ||
      parsed.speakingPace === 'natural'
        ? parsed.speakingPace
        : DEFAULT_SETTINGS.speakingPace;
    const validPause =
      typeof parsed.pauseToleranceMs === 'number' &&
      parsed.pauseToleranceMs >= 600 &&
      parsed.pauseToleranceMs <= 2400
        ? parsed.pauseToleranceMs
        : DEFAULT_SETTINGS.pauseToleranceMs;
    const validVolume =
      typeof parsed.playbackVolume === 'number' &&
      parsed.playbackVolume >= 0 &&
      parsed.playbackVolume <= 1
        ? parsed.playbackVolume
        : DEFAULT_SETTINGS.playbackVolume;
    const migratedAutoDetect =
      typeof parsed.autoDetectLanguage === 'boolean'
        ? parsed.autoDetectLanguage
        : parsed.liveLanguageMode === 'en-US'
          ? false
          : true;
    const allowedLangs = new Set([
      'en', 'te', 'hi', 'ta', 'kn', 'ml', 'bn', 'mr', 'gu', 'es', 'fr', 'de', 'ja', 'ko',
    ]);
    const validLang =
      typeof parsed.preferredLanguage === 'string' && allowedLangs.has(parsed.preferredLanguage)
        ? parsed.preferredLanguage
        : DEFAULT_SETTINGS.preferredLanguage;

    const allowedProviders = new Set(['auto', 'gemini', 'groq', 'openrouter']);
    const validProvider =
      typeof parsed.preferredProvider === 'string' && allowedProviders.has(parsed.preferredProvider)
        ? parsed.preferredProvider
        : DEFAULT_SETTINGS.preferredProvider;

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      preferredProvider: validProvider as NovaSettings['preferredProvider'],
      liveVoiceName:
        typeof parsed.liveVoiceName === 'string' && parsed.liveVoiceName.trim()
          ? parsed.liveVoiceName
          : DEFAULT_SETTINGS.liveVoiceName,
      autoDetectLanguage: migratedAutoDetect,
      preferredLanguage: validLang as NovaSettings['preferredLanguage'],
      multilingualMode:
        typeof parsed.multilingualMode === 'boolean'
          ? parsed.multilingualMode
          : DEFAULT_SETTINGS.multilingualMode,
      speakingPace: validPace,
      pauseToleranceMs: validPause,
      playbackVolume: validVolume,
      selectedMicId: typeof parsed.selectedMicId === 'string' ? parsed.selectedMicId : '',
      saveVoiceHistory:
        typeof parsed.saveVoiceHistory === 'boolean'
          ? parsed.saveVoiceHistory
          : DEFAULT_SETTINGS.saveVoiceHistory,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: NovaSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function exportConversationsJson(conversations: Conversation[]): void {
  const payload = JSON.stringify(
    {
      app: 'NOVA AI',
      exportedAt: new Date().toISOString(),
      conversations: conversations.map((c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          ...m,
          streaming: false,
          attachments: stripAttachmentsForPersistence(m.attachments),
        })),
      })),
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nova-ai-history-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
