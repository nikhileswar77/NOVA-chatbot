import type { MutableRefObject } from 'react';
import {
  BookOpen,
  Code2,
  Compass,
  Lightbulb,
  PenLine,
  SearchCheck,
  ArrowUpRight,
} from 'lucide-react';
import type { Attachment, NovaMode, OrbState } from '../types/nova';
import { NOVA_MODES, QUICK_ACTIONS, getModeDefinition } from '../config/modes';
import { getTimeGreeting } from '../utils/chatHelpers';
import { NovaOrb } from './NovaOrb';
import { Composer } from './Composer';

interface HomeDashboardProps {
  orbState: OrbState;
  audioLevelRef: MutableRefObject<number>;
  dark: boolean;
  mode: NovaMode;
  onModeChange: (mode: NovaMode) => void;
  input: string;
  onInputChange: (val: string) => void;
  attachments: Attachment[];
  onAddAttachments: (items: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSubmit: () => void;
  onQuickAction: (prompt: string, mode: NovaMode) => void;
  onStopStreaming: () => void;
  isStreaming: boolean;
  isVoiceActive: boolean;
  isSpeaking: boolean;
  onToggleVoice: () => void;
  onStopSpeaking: () => void;
  enterToSend: boolean;
}

const ACTION_ICONS = {
  compass: Compass,
  pen: PenLine,
  lightbulb: Lightbulb,
  book: BookOpen,
  code: Code2,
  search: SearchCheck,
};

export function HomeDashboard({
  orbState,
  audioLevelRef,
  dark,
  mode,
  onModeChange,
  input,
  onInputChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onSubmit,
  onQuickAction,
  onStopStreaming,
  isStreaming,
  isVoiceActive,
  isSpeaking,
  onToggleVoice,
  onStopSpeaking,
  enterToSend,
}: HomeDashboardProps) {
  const greeting = getTimeGreeting();
  const modeDef = getModeDefinition(mode);

  const orbCaption =
    orbState === 'listening'
      ? 'Listening live…'
      : orbState === 'processing'
        ? 'Thinking…'
        : orbState === 'speaking'
          ? 'Speaking — tap orb to interrupt'
          : orbState === 'interrupted'
            ? 'Interrupted — listening…'
            : orbState === 'error'
              ? 'Voice needs attention — tap to retry'
              : 'Tap the orb to start live voice';

  return (
    <div className="flex-1 overflow-y-auto nova-scroll px-4 sm:px-8 pb-6">
      <div className="mx-auto max-w-[820px] min-h-full flex flex-col justify-center py-4 sm:py-6">
        {/* Central Identity Orb + Greeting */}
        <div className="flex flex-col items-center text-center mb-5 nova-rise">
          <div className="relative mb-1.5">
            <NovaOrb
              state={orbState}
              size={148}
              dark={dark}
              audioLevelRef={audioLevelRef}
              onClick={orbState === 'speaking' ? onStopSpeaking : onToggleVoice}
              ariaLabel={
                orbState === 'speaking'
                  ? 'Interrupt speech'
                  : isVoiceActive
                    ? 'End live voice session'
                    : 'Start live voice conversation'
              }
            />
          </div>

          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 tracking-wide">
            {orbCaption}
          </p>

          <h1
            className="text-[clamp(1.75rem,3.2vw,2.55rem)] font-semibold tracking-[-0.025em] leading-[1.15] text-slate-900 dark:text-white"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            {greeting}. How can I help?
          </h1>

          <p className="mt-2 text-[14.5px] text-slate-600 dark:text-slate-400 max-w-lg leading-relaxed">
            {modeDef.description}
          </p>
        </div>

        {/* Special AI Mode Selector */}
        <div
          role="tablist"
          aria-label="Assistant mode"
          className="flex items-center justify-center flex-wrap gap-1 mb-3.5 nova-rise"
          style={{ animationDelay: '60ms' }}
        >
          {NOVA_MODES.map((m) => {
            const active = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(m.id)}
                className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white/14 dark:text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.05]'
                }`}
              >
                {m.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Intelligent Composer */}
        <div className="mb-5 nova-rise" style={{ animationDelay: '100ms' }}>
          <Composer
            value={input}
            onChange={onInputChange}
            attachments={attachments}
            onAddAttachments={onAddAttachments}
            onRemoveAttachment={onRemoveAttachment}
            onSubmit={onSubmit}
            onStopStreaming={onStopStreaming}
            isStreaming={isStreaming}
            isVoiceActive={isVoiceActive}
            isSpeaking={isSpeaking}
            onToggleVoice={onToggleVoice}
            onStopSpeaking={onStopSpeaking}
            mode={mode}
            enterToSend={enterToSend}
          />
        </div>

        {/* 6 Quick Action Cards */}
        <section
          aria-label="Quick actions"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 nova-rise"
          style={{ animationDelay: '140ms' }}
        >
          {QUICK_ACTIONS.map((action) => {
            const Icon = ACTION_ICONS[action.icon];
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => onQuickAction(action.prompt, action.mode)}
                className="group relative flex flex-col text-left p-3.5 rounded-2xl border border-slate-200/85 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.025] hover:bg-white dark:hover:bg-white/[0.055] hover:border-blue-400/50 dark:hover:border-blue-400/35 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
              >
                <div className="flex items-center justify-between w-full mb-2">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-500/10 dark:bg-blue-500/12 text-blue-600 dark:text-blue-400">
                    <Icon className="w-4 h-4" />
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-blue-500 dark:group-hover:text-blue-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                </div>
                <span className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {action.title}
                </span>
                <span className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {action.subtitle}
                </span>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
