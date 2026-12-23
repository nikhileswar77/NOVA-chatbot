import { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Info,
  Layers,
  Mic,
  Moon,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  LiveLanguageCode,
  MicPermissionState,
  NovaSettings,
  ResponseStyle,
  SpeakingPace,
  ThinkingLevel,
} from '../types/nova';
import type { AudioInputDevice } from '../hooks/useGeminiLiveVoice';
import { SUPPORTED_VOICE_LANGUAGES } from '../config/languages';
import { LIVE_VOICE_PRESETS } from '../config/modes';
import { NovaLogo } from './NovaLogo';
import { ProviderDashboard } from './ProviderDashboard';

type SettingsTab = 'appearance' | 'voice' | 'intelligence' | 'providers' | 'data' | 'about';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: NovaSettings;
  onUpdateSettings: (patch: Partial<NovaSettings>) => void;
  onStartLiveVoice: () => void;
  isVoiceActive: boolean;
  activeLiveModel: string;
  availableMics: AudioInputDevice[];
  micPermission: MicPermissionState;
  onRefreshDevices: () => void;
  conversationCount: number;
  messageCount: number;
  voiceMessageCount: number;
  onExportHistory: () => void;
  onClearHistory: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'voice', label: 'Voice', icon: Volume2 },
  { id: 'intelligence', label: 'Intelligence', icon: SlidersHorizontal },
  { id: 'providers', label: 'Providers', icon: Layers },
  { id: 'data', label: 'Conversations', icon: Database },
  { id: 'about', label: 'About', icon: Info },
];

const PACE_OPTIONS: Array<{ id: SpeakingPace; label: string }> = [
  { id: 'calm', label: 'Calm' },
  { id: 'natural', label: 'Natural' },
  { id: 'brisk', label: 'Brisk' },
];

function permissionLabel(state: MicPermissionState): string {
  switch (state) {
    case 'granted':
      return 'Allowed';
    case 'denied':
      return 'Blocked in browser';
    case 'prompt':
      return 'Will ask on start';
    default:
      return 'Checked on start';
  }
}

export function SettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onStartLiveVoice,
  isVoiceActive,
  activeLiveModel,
  availableMics,
  micPermission,
  onRefreshDevices,
  conversationCount,
  messageCount,
  voiceMessageCount,
  onExportHistory,
  onClearHistory,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nova-settings-title"
    >
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-[700px] max-h-[84vh] flex flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1018] shadow-[0_32px_90px_rgba(0,0,0,0.35)] dark:shadow-[0_32px_90px_rgba(0,0,0,0.65)] nova-rise">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4.5 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
          <h2
            id="nova-settings-title"
            className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col sm:flex-row flex-1 min-h-0">
          {/* Tab Rail */}
          <nav
            aria-label="Settings sections"
            className="flex sm:flex-col gap-1 p-3 sm:w-[192px] border-b sm:border-b-0 sm:border-r border-slate-200/80 dark:border-white/[0.08] overflow-x-auto sm:overflow-y-auto nova-scroll shrink-0"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Content pane */}
          <div className="flex-1 overflow-y-auto nova-scroll p-6 space-y-6">
            {activeTab === 'appearance' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    Theme
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    Choose between obsidian dark and crisp light appearance.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ theme: 'dark' })}
                      className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                        settings.theme === 'dark'
                          ? 'border-blue-500 bg-blue-500/[0.07] text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <Moon className="w-4 h-4 shrink-0" />
                      <span className="text-sm font-medium">Dark</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ theme: 'light' })}
                      className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                        settings.theme === 'light'
                          ? 'border-blue-500 bg-blue-500/[0.07] text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <Sun className="w-4 h-4 shrink-0" />
                      <span className="text-sm font-medium">Light</span>
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Enter to send
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Press Enter to submit, or Shift + Enter for a new line.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.enterToSend}
                    aria-label="Enter to send"
                    onClick={() => onUpdateSettings({ enterToSend: !settings.enterToSend })}
                    className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                      settings.enterToSend
                        ? 'bg-blue-600'
                        : 'bg-slate-300 dark:bg-white/15'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                        settings.enterToSend ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            {activeTab === 'voice' && (
              <>
                {/* Language & Multilingual */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Automatic language detection
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Detects your spoken language across 14 languages and replies in kind.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoDetectLanguage}
                      aria-label="Automatic language detection"
                      onClick={() =>
                        onUpdateSettings({ autoDetectLanguage: !settings.autoDetectLanguage })
                      }
                      className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                        settings.autoDetectLanguage
                          ? 'bg-blue-600'
                          : 'bg-slate-300 dark:bg-white/15'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          settings.autoDetectLanguage ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="nova-preferred-language"
                      className="block text-sm font-medium text-slate-900 dark:text-white mb-1"
                    >
                      Preferred response language
                    </label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                      Used directly when auto-detect is off, or as the fallback when ambiguous.
                    </p>
                    <select
                      id="nova-preferred-language"
                      value={settings.preferredLanguage}
                      onChange={(e) =>
                        onUpdateSettings({
                          preferredLanguage: e.target.value as LiveLanguageCode,
                        })
                      }
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500/60 cursor-pointer"
                    >
                      <optgroup label="Indian Languages" className="bg-white dark:bg-[#111520]">
                        {SUPPORTED_VOICE_LANGUAGES.filter((l) => l.group === 'indian').map(
                          (lang) => (
                            <option
                              key={lang.code}
                              value={lang.code}
                              className="bg-white dark:bg-[#111520]"
                            >
                              {lang.englishName} ({lang.nativeName})
                            </option>
                          )
                        )}
                      </optgroup>
                      <optgroup label="Global Languages" className="bg-white dark:bg-[#111520]">
                        {SUPPORTED_VOICE_LANGUAGES.filter((l) => l.group === 'global').map(
                          (lang) => (
                            <option
                              key={lang.code}
                              value={lang.code}
                              className="bg-white dark:bg-[#111520]"
                            >
                              {lang.englishName} ({lang.nativeName})
                            </option>
                          )
                        )}
                      </optgroup>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-slate-900 dark:text-white">
                        Multilingual code-switching
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Understands mixed sentences like Telugu-English (Tanglish) and Hinglish.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.multilingualMode}
                      aria-label="Multilingual code-switching"
                      onClick={() =>
                        onUpdateSettings({ multilingualMode: !settings.multilingualMode })
                      }
                      className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                        settings.multilingualMode
                          ? 'bg-violet-600'
                          : 'bg-slate-300 dark:bg-white/15'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          settings.multilingualMode ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Voice Selection */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-baseline justify-between gap-2 mb-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      NOVA Live voice
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {activeLiveModel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    Native Gemini Live audio streaming. Changes apply to new sessions.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {LIVE_VOICE_PRESETS.map((v) => {
                      const active = settings.liveVoiceName === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => onUpdateSettings({ liveVoiceName: v.id })}
                          className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                            active
                              ? 'border-blue-500 bg-blue-500/[0.08] text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                          }`}
                        >
                          <p className="text-[13px] font-semibold leading-tight">{v.name}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {v.tone}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Speaking Pace, Pause Tolerance & Playback Volume */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-slate-900 dark:text-white">
                        Speaking speed
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Guides NOVA’s natural conversational pacing.
                      </p>
                    </div>
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] shrink-0">
                      {PACE_OPTIONS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onUpdateSettings({ speakingPace: p.id })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            settings.speakingPace === p.id
                              ? 'bg-white dark:bg-white/15 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <label htmlFor="nova-pause-slider" className="font-medium text-slate-900 dark:text-white">
                        Pause tolerance
                      </label>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {(settings.pauseToleranceMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                      Waits longer during natural pauses before ending your turn.
                    </p>
                    <input
                      id="nova-pause-slider"
                      type="range"
                      min={600}
                      max={2400}
                      step={100}
                      value={settings.pauseToleranceMs}
                      onChange={(e) =>
                        onUpdateSettings({ pauseToleranceMs: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <label htmlFor="nova-volume-slider" className="font-medium text-slate-900 dark:text-white">
                        Audio playback volume
                      </label>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {Math.round(settings.playbackVolume * 100)}%
                      </span>
                    </div>
                    <input
                      id="nova-volume-slider"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.playbackVolume}
                      onChange={(e) =>
                        onUpdateSettings({ playbackVolume: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Microphone & Permission Status */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Mic className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Microphone
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-medium ${
                          micPermission === 'granted'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : micPermission === 'denied'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {permissionLabel(micPermission)}
                      </span>
                      <button
                        type="button"
                        onClick={onRefreshDevices}
                        aria-label="Refresh microphones"
                        title="Refresh microphone list"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <select
                    aria-label="Select microphone"
                    value={settings.selectedMicId}
                    onChange={(e) => onUpdateSettings({ selectedMicId: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 text-sm bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500/60 cursor-pointer"
                  >
                    <option value="" className="bg-white dark:bg-[#111520]">
                      System default microphone
                    </option>
                    {availableMics.map((mic) => (
                      <option
                        key={mic.deviceId}
                        value={mic.deviceId}
                        className="bg-white dark:bg-[#111520]"
                      >
                        {mic.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Voice History & Launch */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-slate-900 dark:text-white">
                        Save voice conversation history
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Keep spoken transcripts synced with your chats ({voiceMessageCount} saved).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.saveVoiceHistory}
                      aria-label="Save voice conversation history"
                      onClick={() =>
                        onUpdateSettings({ saveVoiceHistory: !settings.saveVoiceHistory })
                      }
                      className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                        settings.saveVoiceHistory
                          ? 'bg-blue-600'
                          : 'bg-slate-300 dark:bg-white/15'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          settings.saveVoiceHistory ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        if (!isVoiceActive) onStartLiveVoice();
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-900 text-white dark:bg-white dark:text-slate-950 hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      {isVoiceActive ? 'Voice session active' : 'Start live voice session'}
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 text-right">
                      API key managed in AI Studio Secrets
                    </p>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'intelligence' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    Response style
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    Controls how concise or comprehensive NOVA makes its answers.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['concise', 'balanced', 'detailed'] as ResponseStyle[]).map((style) => {
                      const active = settings.responseStyle === style;
                      return (
                        <button
                          key={style}
                          type="button"
                          onClick={() => onUpdateSettings({ responseStyle: style })}
                          className={`py-2.5 px-3 rounded-xl text-[13px] font-medium capitalize border transition-all cursor-pointer ${
                            active
                              ? 'border-blue-500 bg-blue-500/[0.08] text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                          }`}
                        >
                          {style}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    Reasoning depth
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    Higher depth spends more time reasoning for complex math, coding, and research.
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {(['minimal', 'low', 'medium', 'high'] as ThinkingLevel[]).map((level) => {
                      const active = settings.thinkingLevel === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          onClick={() => onUpdateSettings({ thinkingLevel: level })}
                          className={`py-2 px-2 rounded-xl text-xs font-medium capitalize border transition-all cursor-pointer ${
                            active
                              ? 'border-violet-500 bg-violet-500/[0.09] text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                          }`}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
                  <label
                    htmlFor="nova-custom-instructions"
                    className="block text-sm font-semibold text-slate-900 dark:text-white mb-1"
                  >
                    Custom instructions
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-2.5">
                    Share your role, preferred format, or tone so NOVA adapts across every mode.
                  </p>
                  <textarea
                    id="nova-custom-instructions"
                    rows={4}
                    maxLength={1200}
                    value={settings.customInstructions}
                    onChange={(e) => onUpdateSettings({ customInstructions: e.target.value })}
                    placeholder="Example: I am a software engineer. Prefer TypeScript examples and lead with the architectural trade-offs."
                    className="w-full rounded-xl p-3 text-sm bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60 resize-none nova-scroll"
                  />
                </div>
              </>
            )}

            {activeTab === 'providers' && (
              <ProviderDashboard
                preferredProvider={settings.preferredProvider}
                onChangePreferredProvider={(pref) =>
                  onUpdateSettings({ preferredProvider: pref })
                }
              />
            )}

            {activeTab === 'data' && (
              <>
                <div className="grid grid-cols-2 gap-4 pb-4 border-b border-slate-200/80 dark:border-white/[0.08]">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Saved conversations</p>
                    <p className="text-2xl font-semibold text-slate-900 dark:text-white tabular-nums mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                      {conversationCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total messages</p>
                    <p className="text-2xl font-semibold text-slate-900 dark:text-white tabular-nums mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                      {messageCount}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Export history
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Download all saved conversations as a portable JSON file.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onExportHistory}
                    disabled={conversationCount === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                        Clear chat history
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Permanently removes all saved conversations from this browser.
                      </p>
                    </div>
                    {!confirmClear ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        disabled={conversationCount === 0}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear all</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClearHistory();
                            setConfirmClear(false);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Confirm delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {activeTab === 'about' && (
              <div className="space-y-4">
                <NovaLogo />
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  NOVA AI is a personal intelligence workspace designed for calm focus,
                  deep reasoning, fluid voice interaction, and multimodal file analysis.
                </p>
                <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  <p>
                    <strong className="text-slate-800 dark:text-slate-200 font-medium">
                      Dedicated Modes:
                    </strong>{' '}
                    General, Study, Creative, Developer, Research, and Personal — each tuned
                    with tailored guidance and reasoning depth.
                  </p>
                  <p>
                    <strong className="text-slate-800 dark:text-slate-200 font-medium">
                      Multimodal Input:
                    </strong>{' '}
                    Attach PNG, JPEG, WebP, or GIF images, PDF documents, and text or source
                    code files directly inside the composer.
                  </p>
                  <p>
                    <strong className="text-slate-800 dark:text-slate-200 font-medium">
                      Privacy & Storage:
                    </strong>{' '}
                    API credentials are managed exclusively on the server. Your conversation
                    history stays locally in this browser and can be exported or cleared anytime.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
