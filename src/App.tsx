import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Moon,
  PanelLeft,
  Plus,
  Settings,
  Sun,
  VolumeX,
} from 'lucide-react';
import type {
  Attachment,
  ChatMessage,
  Conversation,
  LiveLanguageCode,
  NovaMode,
  NovaSettings,
  OrbState,
} from './types/nova';
import { NOVA_MODES, getModeDefinition } from './config/modes';
import { createId, deriveConversationTitle } from './utils/chatHelpers';
import { buildHistorySummaryForVoice } from './utils/audioPcm';
import {
  clearStoredConversations,
  exportConversationsJson,
  loadConversations,
  loadSettings,
  saveConversations,
  saveSettings,
} from './utils/storage';
import { useGeminiLiveVoice } from './hooks/useGeminiLiveVoice';
import { Sidebar } from './components/Sidebar';
import { HomeDashboard } from './components/HomeDashboard';
import { MessageList } from './components/MessageList';
import { Composer } from './components/Composer';
import { SettingsModal } from './components/SettingsModal';
import { VoiceLivePanel } from './components/VoiceLivePanel';
import { NovaLogo } from './components/NovaLogo';

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<NovaSettings>(() => loadSettings());
  const [mode, setMode] = useState<NovaMode>('general');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const activeIdRef = useRef<string | null>(activeId);
  const modeRef = useRef<NovaMode>(mode);
  const conversationsRef = useRef<Conversation[]>(conversations);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveSettings(settings);
  }, [settings]);

  // Persist conversations
  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  // Keep mobile drawer closed when viewport shrinks below desktop breakpoint
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        setSidebarOpen(false);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Sync mode selector when switching into an existing conversation
  useEffect(() => {
    if (activeConversation) {
      setMode(activeConversation.mode);
    }
  }, [activeConversation?.id]);

  const updateConversation = useCallback(
    (convId: string, updater: (prev: Conversation) => Conversation) => {
      setConversations((prev) => prev.map((c) => (c.id === convId ? updater(c) : c)));
    },
    []
  );

  const generateSmartTitle = useCallback(
    async (convId: string, firstMessageText: string) => {
      try {
        const res = await fetch('/api/title', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: firstMessageText }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { title?: string };
        const clean = data.title?.trim();
        if (clean) {
          updateConversation(convId, (c) => ({ ...c, title: clean }));
        }
      } catch {
        // Keep derived fallback title
      }
    },
    [updateConversation]
  );

  // Commit each completed real-time Gemini Live voice turn into unified chat history
  const saveVoiceHistoryRef = useRef(settings.saveVoiceHistory);
  useEffect(() => {
    saveVoiceHistoryRef.current = settings.saveVoiceHistory;
  }, [settings.saveVoiceHistory]);

  const handleVoiceTurnCommitted = useCallback(
    (userText: string, assistantText: string, languageLabel?: string) => {
      if (!saveVoiceHistoryRef.current) return;
      const now = Date.now();
      const newMessages: ChatMessage[] = [];
      if (userText.trim()) {
        newMessages.push({
          id: createId('msg'),
          role: 'user',
          content: userText.trim(),
          createdAt: now,
          mode: modeRef.current,
          fromVoice: true,
          languageLabel,
        });
      }
      if (assistantText.trim()) {
        newMessages.push({
          id: createId('msg'),
          role: 'assistant',
          content: assistantText.trim(),
          createdAt: now + 1,
          mode: modeRef.current,
          fromVoice: true,
          languageLabel,
        });
      }
      if (newMessages.length === 0) return;

      const currentId = activeIdRef.current;
      if (!currentId) {
        const newConvId = createId('conv');
        const seedTitle = userText.trim() || assistantText.trim();
        const newConv: Conversation = {
          id: newConvId,
          title: deriveConversationTitle(seedTitle),
          mode: modeRef.current,
          messages: newMessages,
          createdAt: now,
          updatedAt: now,
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveId(newConvId);
        activeIdRef.current = newConvId;
        if (userText.trim()) {
          void generateSmartTitle(newConvId, userText.trim());
        }
      } else {
        updateConversation(currentId, (c) => ({
          ...c,
          mode: modeRef.current,
          updatedAt: now,
          messages: [...c.messages, ...newMessages],
        }));
      }
    },
    [generateSmartTitle, updateConversation]
  );

  const getVoiceHistorySummary = useCallback(() => {
    const currentId = activeIdRef.current;
    if (!currentId) return '';
    const conv = conversationsRef.current.find((c) => c.id === currentId);
    if (!conv) return '';
    return buildHistorySummaryForVoice(conv.messages);
  }, []);

  const liveVoice = useGeminiLiveVoice({
    mode,
    responseStyle: settings.responseStyle,
    customInstructions: settings.customInstructions,
    voiceName: settings.liveVoiceName,
    autoDetectLanguage: settings.autoDetectLanguage,
    preferredLanguage: settings.preferredLanguage,
    multilingualMode: settings.multilingualMode,
    speakingPace: settings.speakingPace,
    pauseToleranceMs: settings.pauseToleranceMs,
    playbackVolume: settings.playbackVolume,
    selectedMicId: settings.selectedMicId,
    getHistorySummary: getVoiceHistorySummary,
    onTurnCommitted: handleVoiceTurnCommitted,
  });

  const handleToggleVoice = useCallback(() => {
    if (liveVoice.isActive) {
      if (liveVoice.status === 'error' || liveVoice.status === 'disconnected') {
        liveVoice.retryConnection();
      } else {
        liveVoice.endConversation();
      }
    } else {
      abortRef.current?.abort();
      void liveVoice.startConversation();
    }
  }, [liveVoice]);

  const orbState: OrbState =
    liveVoice.status === 'error' || liveVoice.status === 'disconnected'
      ? 'error'
      : liveVoice.status === 'interrupted'
        ? 'interrupted'
        : liveVoice.status === 'speaking'
          ? 'speaking'
          : liveVoice.status === 'listening'
            ? 'listening'
            : liveVoice.status === 'processing' ||
                liveVoice.status === 'connecting' ||
                liveVoice.status === 'reconnecting' ||
                isStreaming
              ? 'processing'
              : 'idle';

  const streamAssistantReply = useCallback(
    async (
      convId: string,
      historyForApi: ChatMessage[],
      assistantMsgId: string,
      activeMode: NovaMode
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current = true;
      setIsStreaming(true);

      const STALL_TIMEOUT_MS = 45_000;
      let timedOut = false;
      let watchdogTimer: number | null = null;
      const resetWatchdog = () => {
        if (watchdogTimer !== null) {
          window.clearTimeout(watchdogTimer);
        }
        watchdogTimer = window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, STALL_TIMEOUT_MS);
      };
      resetWatchdog();

      let accumulated = '';
      let hadError = false;

      const processSseEventBlock = (rawEvent: string) => {
        const lines = rawEvent.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonText = trimmed.slice(5).trim();
          if (!jsonText) continue;
          try {
            const evt = JSON.parse(jsonText) as {
              type: string;
              text?: string;
              status?: ChatMessage['streamStatus'];
              error?: string;
              code?: string;
              provider?: ChatMessage['providerId'];
              providerName?: string;
              model?: string;
              configuredModel?: string;
              modelSource?: ChatMessage['providerModelSource'];
              responseTimeMs?: number;
              connectionStatus?: ChatMessage['connectionStatus'];
              fallbackTrail?: ChatMessage['fallbackTrail'];
              fallbackUsed?: boolean;
              fallbackReason?: string;
              attemptedProviders?: ChatMessage['attemptedProviders'];
              errors?: ChatMessage['errorDetails'];
            };
            if (evt.type === 'status' && evt.status) {
              updateConversation(convId, (c) => ({
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        streamStatus: evt.status,
                        providerId: evt.provider ?? m.providerId,
                        providerName: evt.providerName ?? m.providerName,
                      }
                    : m
                ),
              }));
            } else if (evt.type === 'meta' || evt.type === 'done') {
              updateConversation(convId, (c) => ({
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        providerId: evt.provider ?? m.providerId,
                        providerName: evt.providerName ?? m.providerName,
                        providerModel: evt.model ?? m.providerModel,
                        providerConfiguredModel: evt.configuredModel ?? m.providerConfiguredModel,
                        providerModelSource: evt.modelSource ?? m.providerModelSource,
                        responseTimeMs:
                          typeof evt.responseTimeMs === 'number'
                            ? evt.responseTimeMs
                            : m.responseTimeMs,
                        connectionStatus: evt.connectionStatus ?? m.connectionStatus,
                        fallbackTrail: evt.fallbackTrail ?? m.fallbackTrail,
                        fallbackUsed: evt.fallbackUsed ?? m.fallbackUsed,
                        fallbackReason: evt.fallbackReason ?? m.fallbackReason,
                        attemptedProviders: evt.attemptedProviders ?? m.attemptedProviders,
                      }
                    : m
                ),
              }));
            } else if (evt.type === 'delta' && evt.text) {
              accumulated += evt.text;
              const snapshot = accumulated;
              updateConversation(convId, (c) => ({
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: snapshot, streamStatus: 'responding' }
                    : m
                ),
              }));
            } else if (evt.type === 'error') {
              hadError = true;
              updateConversation(convId, (c) => ({
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: evt.error || 'An error occurred while generating a response.',
                        error: true,
                        errorCode: evt.code,
                        attemptedProviders: evt.attemptedProviders,
                        errorDetails: evt.errors,
                        streaming: false,
                        streamStatus: undefined,
                      }
                    : m
                ),
              }));
            }
          } catch {
            // Skip malformed SSE chunk
          }
        }
      };

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: activeMode,
            responseStyle: settings.responseStyle,
            thinkingLevel: settings.thinkingLevel,
            customInstructions: settings.customInstructions,
            preferredProvider: settings.preferredProvider,
            messages: historyForApi
              .filter((m) => !m.error && (m.content.trim() || (m.attachments?.length ?? 0) > 0))
              .map((m) => ({
                role: m.role,
                content: m.content,
                attachments: m.attachments?.map((a) => ({
                  name: a.name,
                  mimeType: a.mimeType,
                  kind: a.kind,
                  data: a.data,
                  textContent: a.textContent,
                })),
              })),
          }),
        });

        resetWatchdog();

        const contentType = response.headers.get('content-type') ?? '';
        if (!response.ok || !contentType.includes('text/event-stream')) {
          let errMsg = `Unable to reach NOVA (${response.status}).`;
          let errCode = 'HTTP_ERROR';
          let attemptedProviders: ChatMessage['attemptedProviders'];
          let errorDetails: ChatMessage['errorDetails'];
          try {
            const payload = (await response.json()) as {
              error?: string;
              code?: string;
              attemptedProviders?: ChatMessage['attemptedProviders'];
              errors?: ChatMessage['errorDetails'];
            };
            if (payload.error) errMsg = payload.error;
            if (payload.code) errCode = payload.code;
            if (payload.attemptedProviders) attemptedProviders = payload.attemptedProviders;
            if (payload.errors) errorDetails = payload.errors;
          } catch {
            // Keep default message
          }
          hadError = true;
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: errMsg,
                    error: true,
                    errorCode: errCode,
                    attemptedProviders,
                    errorDetails,
                    streaming: false,
                    streamStatus: undefined,
                  }
                : m
            ),
          }));
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error('Streaming response body was unavailable.');
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          resetWatchdog();
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            processSseEventBlock(rawEvent);
          }
        }

        if (buffer.trim()) {
          processSseEventBlock(buffer);
        }

        if (!hadError) {
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: accumulated || 'No response text was returned.',
                    error: !accumulated,
                    errorCode: !accumulated ? 'EMPTY_RESPONSE' : m.errorCode,
                    streaming: false,
                    streamStatus: undefined,
                  }
                : m
            ),
          }));
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? timedOut
                  ? {
                      ...m,
                      content:
                        accumulated ||
                        'Request timed out waiting for the AI provider to respond. Please try again.',
                      error: !accumulated,
                      errorCode: !accumulated ? 'CLIENT_TIMEOUT' : m.errorCode,
                      streaming: false,
                      streamStatus: undefined,
                    }
                  : {
                      ...m,
                      content: accumulated || 'Generation stopped.',
                      streaming: false,
                      streamStatus: undefined,
                    }
                : m
            ),
          }));
        } else {
          const message =
            err instanceof Error
              ? err.message
              : 'Network error. Please check your connection and try again.';
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: message,
                    error: true,
                    errorCode: 'NETWORK_ERROR',
                    streaming: false,
                    streamStatus: undefined,
                  }
                : m
            ),
          }));
        }
      } finally {
        if (watchdogTimer !== null) {
          window.clearTimeout(watchdogTimer);
        }
        if (abortRef.current === controller) {
          abortRef.current = null;
          inFlightRef.current = false;
          setIsStreaming(false);
        }
      }
    },
    [
      settings.responseStyle,
      settings.thinkingLevel,
      settings.customInstructions,
      settings.preferredProvider,
      updateConversation,
    ]
  );

  const sendMessage = useCallback(
    async (textOverride?: string, modeOverride?: NovaMode) => {
      const content = (textOverride ?? input).trim();
      const pendingAttachments = textOverride !== undefined ? [] : attachments;
      if ((!content && pendingAttachments.length === 0) || isStreaming || inFlightRef.current) {
        return;
      }
      inFlightRef.current = true;

      if (liveVoice.status === 'speaking') {
        liveVoice.stopSpeaking();
      }

      const targetMode = modeOverride ?? mode;
      if (modeOverride) setMode(modeOverride);

      const userMessage: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        content,
        createdAt: Date.now(),
        mode: targetMode,
        attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
      };

      const assistantMsgId = createId('msg');
      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        mode: targetMode,
        streaming: true,
        streamStatus: 'connecting',
      };

      if (textOverride === undefined) {
        setInput('');
        setAttachments([]);
      }

      if (!activeConversation) {
        const newConvId = createId('conv');
        const initialTitle = deriveConversationTitle(
          content || pendingAttachments[0]?.name || 'New conversation'
        );
        const newConv: Conversation = {
          id: newConvId,
          title: initialTitle,
          mode: targetMode,
          messages: [userMessage, placeholderAssistant],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveId(newConvId);

        if (content) {
          void generateSmartTitle(newConvId, content);
        }
        await streamAssistantReply(newConvId, [userMessage], assistantMsgId, targetMode);
      } else {
        const convId = activeConversation.id;
        const priorMessages = activeConversation.messages;
        updateConversation(convId, (c) => ({
          ...c,
          mode: targetMode,
          updatedAt: Date.now(),
          messages: [...c.messages, userMessage, placeholderAssistant],
        }));

        await streamAssistantReply(
          convId,
          [...priorMessages, userMessage],
          assistantMsgId,
          targetMode
        );
      }
    },
    [
      input,
      attachments,
      isStreaming,
      liveVoice,
      mode,
      activeConversation,
      generateSmartTitle,
      streamAssistantReply,
      updateConversation,
    ]
  );

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleRegenerate = useCallback(
    (assistantMessageId: string) => {
      if (!activeConversation || isStreaming || inFlightRef.current) return;
      const idx = activeConversation.messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;
      inFlightRef.current = true;

      const historyBefore = activeConversation.messages.slice(0, idx);
      const newAssistantId = createId('msg');
      const placeholder: ChatMessage = {
        id: newAssistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        mode: activeConversation.mode,
        streaming: true,
        streamStatus: 'connecting',
      };

      updateConversation(activeConversation.id, (c) => ({
        ...c,
        updatedAt: Date.now(),
        messages: [...historyBefore, placeholder],
      }));

      void streamAssistantReply(
        activeConversation.id,
        historyBefore,
        newAssistantId,
        activeConversation.mode
      );
    },
    [activeConversation, isStreaming, streamAssistantReply, updateConversation]
  );

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    inFlightRef.current = false;
    liveVoice.endConversation();
    setActiveId(null);
    setInput('');
    setAttachments([]);
    setIsStreaming(false);
  }, [liveVoice]);

  const handleRenameConversation = useCallback(
    (id: string, title: string) => {
      updateConversation(id, (c) => ({ ...c, title }));
    },
    [updateConversation]
  );

  const handleDeleteConversation = useCallback(
    (id: string) => {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        abortRef.current?.abort();
        liveVoice.endConversation();
        setActiveId(null);
      }
    },
    [activeId, liveVoice]
  );

  const handleClearHistory = useCallback(() => {
    abortRef.current?.abort();
    liveVoice.endConversation();
    clearStoredConversations();
    setConversations([]);
    setActiveId(null);
    setIsStreaming(false);
  }, [liveVoice]);

  const handleModeChange = useCallback(
    (nextMode: NovaMode) => {
      setMode(nextMode);
      if (activeConversation) {
        updateConversation(activeConversation.id, (c) => ({ ...c, mode: nextMode }));
      }
    },
    [activeConversation, updateConversation]
  );

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<NovaSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const totalMessages = useMemo(
    () => conversations.reduce((sum, c) => sum + c.messages.length, 0),
    [conversations]
  );

  const voiceMessageCount = useMemo(
    () =>
      conversations.reduce(
        (sum, c) => sum + c.messages.filter((m) => m.fromVoice).length,
        0
      ),
    [conversations]
  );

  const modeDef = getModeDefinition(mode);

  return (
    <div className="flex h-full w-full overflow-hidden nova-ambient-light text-slate-900 dark:text-slate-100">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        isOpen={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        onCollapseDesktop={() => setSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectConversation={(id) => {
          abortRef.current?.abort();
          liveVoice.endConversation();
          setActiveId(id);
        }}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
        <header className="flex items-center justify-between gap-4 px-4 sm:px-6 h-16 shrink-0 border-b border-slate-200/70 dark:border-white/[0.06] bg-white/50 dark:bg-[#06070B]/40 backdrop-blur-xl">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors shrink-0 cursor-pointer"
            >
              <PanelLeft className="w-[18px] h-[18px]" />
            </button>

            {(!sidebarOpen || !activeConversation) && (
              <div className={sidebarOpen ? 'lg:hidden' : ''}>
                <NovaLogo compact={false} />
              </div>
            )}

            {activeConversation && (
              <div className="hidden sm:flex items-center gap-2 min-w-0">
                <h1 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[340px]">
                  {activeConversation.title}
                </h1>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  {modeDef.label}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {liveVoice.status === 'speaking' && (
              <button
                type="button"
                onClick={liveVoice.stopSpeaking}
                aria-label="Stop speaking"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium text-violet-700 dark:text-violet-300 bg-violet-100 dark:bg-violet-500/15 hover:bg-violet-200 dark:hover:bg-violet-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Stop voice</span>
              </button>
            )}

            {activeConversation && (
              <button
                type="button"
                onClick={handleNewChat}
                aria-label="Start new chat"
                title="New chat"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">New chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              aria-label={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              {settings.theme === 'dark' ? (
                <Sun className="w-[18px] h-[18px]" />
              ) : (
                <Moon className="w-[18px] h-[18px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              title="Settings"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>
          </div>
        </header>

        {!activeConversation ? (
          <HomeDashboard
            orbState={orbState}
            audioLevelRef={liveVoice.audioLevelRef}
            dark={settings.theme === 'dark'}
            mode={mode}
            onModeChange={handleModeChange}
            input={input}
            onInputChange={setInput}
            attachments={attachments}
            onAddAttachments={(items) => setAttachments((prev) => [...prev, ...items])}
            onRemoveAttachment={(id) =>
              setAttachments((prev) => prev.filter((a) => a.id !== id))
            }
            onSubmit={() => void sendMessage()}
            onQuickAction={(prompt, targetMode) => void sendMessage(prompt, targetMode)}
            onStopStreaming={handleStopStreaming}
            isStreaming={isStreaming}
            isVoiceActive={liveVoice.isActive}
            isSpeaking={liveVoice.status === 'speaking'}
            onToggleVoice={handleToggleVoice}
            onStopSpeaking={liveVoice.stopSpeaking}
            enterToSend={settings.enterToSend}
          />
        ) : (
          <>
            <div className="px-4 sm:px-8 pt-2.5 pb-1 shrink-0">
              <div className="mx-auto max-w-[820px] flex items-center gap-1 overflow-x-auto nova-scroll pb-1">
                {NOVA_MODES.map((m) => {
                  const active = m.id === mode;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleModeChange(m.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-white/14 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/50 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <MessageList
              messages={activeConversation.messages}
              dark={settings.theme === 'dark'}
              isStreaming={isStreaming}
              orbState={orbState}
              onCopy={handleCopy}
              onRegenerate={handleRegenerate}
              onContinueByVoice={() => {
                if (!liveVoice.isActive) {
                  void liveVoice.startConversation();
                }
              }}
            />

            <div className="px-4 sm:px-8 pb-4 pt-2 shrink-0 bg-gradient-to-t from-[#F6F7FB] via-[#F6F7FB]/90 to-transparent dark:from-[#06070B] dark:via-[#06070B]/92 dark:to-transparent">
              <div className="mx-auto max-w-[820px]">
                <Composer
                  value={input}
                  onChange={setInput}
                  attachments={attachments}
                  onAddAttachments={(items) => setAttachments((prev) => [...prev, ...items])}
                  onRemoveAttachment={(id) =>
                    setAttachments((prev) => prev.filter((a) => a.id !== id))
                  }
                  onSubmit={() => void sendMessage()}
                  onStopStreaming={handleStopStreaming}
                  isStreaming={isStreaming}
                  isVoiceActive={liveVoice.isActive}
                  isSpeaking={liveVoice.status === 'speaking'}
                  onToggleVoice={handleToggleVoice}
                  onStopSpeaking={liveVoice.stopSpeaking}
                  mode={mode}
                  enterToSend={settings.enterToSend}
                  compact
                />
              </div>
            </div>
          </>
        )}
      </main>

      <VoiceLivePanel
        status={liveVoice.status}
        isMuted={liveVoice.isMuted}
        userTranscript={liveVoice.userTranscript}
        assistantTranscript={liveVoice.assistantTranscript}
        error={liveVoice.error}
        reconnectAttempt={liveVoice.reconnectAttempt}
        activeModel={liveVoice.activeModel}
        detectedLanguage={liveVoice.detectedLanguage}
        elapsedSeconds={liveVoice.elapsedSeconds}
        sessionNotice={liveVoice.sessionNotice}
        diagnostics={liveVoice.diagnostics}
        audioLevelRef={liveVoice.audioLevelRef}
        dark={settings.theme === 'dark'}
        voiceName={settings.liveVoiceName}
        autoDetectLanguage={settings.autoDetectLanguage}
        preferredLanguage={settings.preferredLanguage}
        playbackVolume={settings.playbackVolume}
        onChangeLanguage={(autoDetect, code?: LiveLanguageCode) =>
          handleUpdateSettings({
            autoDetectLanguage: autoDetect,
            ...(code ? { preferredLanguage: code } : {}),
          })
        }
        onChangeVolume={(vol) => handleUpdateSettings({ playbackVolume: vol })}
        onToggleMute={liveVoice.toggleMute}
        onStopSpeaking={liveVoice.stopSpeaking}
        onRetry={liveVoice.retryConnection}
        onRestartMic={() => void liveVoice.restartMicrophone()}
        onResumePlayback={() => void liveVoice.resumePlayback()}
        onEnd={liveVoice.endConversation}
        fallbackMessages={activeConversation?.messages ?? []}
        mode={mode}
        responseStyle={settings.responseStyle}
        customInstructions={settings.customInstructions}
        preferredProvider={settings.preferredProvider}
        onFallbackTurnCommitted={handleVoiceTurnCommitted}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onStartLiveVoice={() => void liveVoice.startConversation()}
        isVoiceActive={liveVoice.isActive}
        activeLiveModel={liveVoice.activeModel}
        availableMics={liveVoice.availableMics}
        micPermission={liveVoice.micPermission}
        onRefreshDevices={() => void liveVoice.refreshDevices()}
        conversationCount={conversations.length}
        messageCount={totalMessages}
        voiceMessageCount={voiceMessageCount}
        onExportHistory={() => exportConversationsJson(conversations)}
        onClearHistory={handleClearHistory}
      />
    </div>
  );
}
