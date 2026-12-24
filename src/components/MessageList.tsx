import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  AudioLines,
  Check,
  ChevronDown,
  Copy,
  FileText,
  RotateCcw,
} from 'lucide-react';
import type { ChatMessage, OrbState } from '../types/nova';
import { formatFileSize } from '../utils/chatHelpers';
import { MarkdownRenderer } from './MarkdownRenderer';
import { NovaOrb } from './NovaOrb';

interface MessageListProps {
  messages: ChatMessage[];
  dark: boolean;
  isStreaming: boolean;
  orbState: OrbState;
  onCopy: (content: string) => void;
  onRegenerate: (assistantMessageId: string) => void;
  onContinueByVoice: () => void;
}

export function MessageList({
  messages,
  dark,
  isStreaming,
  orbState,
  onCopy,
  onRegenerate,
  onContinueByVoice,
}: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [showJumpButton, setShowJumpButton] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const autoScrollEnabledRef = useRef(true);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 120;
    autoScrollEnabledRef.current = nearBottom;
    setShowJumpButton(!nearBottom);
  };

  useEffect(() => {
    if (autoScrollEnabledRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages, isStreaming]);

  const scrollToBottom = () => {
    autoScrollEnabledRef.current = true;
    setShowJumpButton(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCopyClick = (msg: ChatMessage) => {
    onCopy(msg.content);
    setCopiedId(msg.id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === msg.id ? null : current));
    }, 1800);
  };

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto nova-scroll px-4 sm:px-8 pt-6 pb-8"
      >
        <div className="mx-auto max-w-[820px] space-y-7">
          {messages.map((msg, idx) => {
            const isLast = idx === messages.length - 1;

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1.5 nova-rise">
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
                      {msg.attachments.map((att) =>
                        att.kind === 'image' && att.previewUrl ? (
                          <img
                            key={att.id}
                            src={att.previewUrl}
                            alt={att.name}
                            className="max-h-52 max-w-[260px] rounded-2xl object-cover border border-slate-200 dark:border-white/10"
                          />
                        ) : (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-white/[0.05] text-xs"
                          >
                            <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                            <span className="font-medium text-slate-800 dark:text-slate-100 truncate max-w-[180px]">
                              {att.name}
                            </span>
                            <span className="text-slate-400 tabular-nums">
                              {formatFileSize(att.size)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {msg.content && (
                    <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tr-md px-4.5 py-3 text-[15px] leading-relaxed bg-slate-900 text-white dark:bg-white/[0.11] dark:text-slate-100 whitespace-pre-wrap break-words shadow-sm">
                      {msg.content}
                    </div>
                  )}
                  {msg.fromVoice && (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 px-1">
                      Voice message
                      {msg.languageLabel ? ` · ${msg.languageLabel}` : ''}
                    </span>
                  )}
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3.5 sm:gap-4 nova-rise">
                <div className="shrink-0 mt-0.5">
                  <NovaOrb
                    state={
                      msg.streaming
                        ? orbState === 'idle'
                          ? 'processing'
                          : orbState
                        : 'idle'
                    }
                    size={36}
                    dark={dark}
                  />
                </div>

                <div className="flex-1 min-w-0 pt-1">
                  {msg.error ? (
                    <div
                      role="alert"
                      className="rounded-2xl p-4 border border-rose-200 dark:border-rose-500/25 bg-rose-50/90 dark:bg-rose-500/[0.08] text-rose-900 dark:text-rose-100"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-300">
                              Error
                            </span>
                            {msg.errorCode && (
                              <span className="text-[10.5px] font-mono text-rose-600/80 dark:text-rose-300/75">
                                {msg.errorCode}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-medium leading-relaxed break-words">
                            {msg.content || 'Something went wrong while generating a response.'}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onRegenerate(msg.id)}
                              disabled={isStreaming}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Try again</span>
                            </button>
                          </div>

                          <details className="mt-3 group">
                            <summary className="inline-flex items-center gap-1 text-[11.5px] font-medium text-rose-700/90 dark:text-rose-200/85 hover:text-rose-900 dark:hover:text-rose-100 cursor-pointer select-none list-none">
                              <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                              <span>Diagnostic details</span>
                            </summary>
                            <div className="mt-2 rounded-xl border border-rose-200/80 dark:border-rose-400/20 bg-white/70 dark:bg-black/25 p-3 text-[11.5px] font-mono leading-relaxed text-rose-900/90 dark:text-rose-100/85 space-y-1.5 overflow-x-auto">
                              <div>
                                <span className="opacity-65">Code:</span>{' '}
                                <span>{msg.errorCode || 'UNKNOWN_ERROR'}</span>
                              </div>
                              {msg.attemptedProviders && msg.attemptedProviders.length > 0 && (
                                <div>
                                  <span className="opacity-65">Attempted:</span>{' '}
                                  <span>{msg.attemptedProviders.join(' → ')}</span>
                                </div>
                              )}
                              <div>
                                <span className="opacity-65">Message:</span>{' '}
                                <span className="break-words">{msg.content}</span>
                              </div>
                              {msg.errorDetails && msg.errorDetails.length > 0 && (
                                <div className="pt-1 border-t border-rose-200/70 dark:border-rose-400/15 space-y-1">
                                  <div className="opacity-65">Provider breakdown:</div>
                                  {msg.errorDetails.map((detail, dIdx) => (
                                    <div key={`${detail.provider}-${dIdx}`} className="break-words">
                                      <span className="font-semibold">{detail.provider}</span>{' '}
                                      <span className="opacity-70">[{detail.category}]</span>:{' '}
                                      {detail.message}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </details>
                        </div>
                      </div>
                    </div>
                  ) : msg.streaming && !msg.content ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center gap-2.5 py-2 text-sm text-slate-500 dark:text-slate-400"
                    >
                      <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                        <span className="w-0.5 h-full rounded-full bg-blue-500 nova-wave-bar" style={{ animationDelay: '0ms' }} />
                        <span className="w-0.5 h-full rounded-full bg-indigo-500 nova-wave-bar" style={{ animationDelay: '160ms' }} />
                        <span className="w-0.5 h-full rounded-full bg-violet-500 nova-wave-bar" style={{ animationDelay: '320ms' }} />
                      </div>
                      <span>
                        {msg.streamStatus === 'connecting'
                          ? msg.providerName
                            ? `Connecting to ${msg.providerName}…`
                            : 'Connecting…'
                          : msg.streamStatus === 'responding'
                            ? msg.providerName
                              ? `Responding via ${msg.providerName}…`
                              : 'Responding…'
                            : msg.providerName
                              ? `Thinking via ${msg.providerName}…`
                              : 'Thinking…'}
                      </span>
                    </div>
                  ) : (
                    <>
                      <MarkdownRenderer content={msg.content} streaming={msg.streaming} />
                      {msg.streaming && (
                        <div
                          role="status"
                          aria-live="polite"
                          className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-600/80 dark:text-blue-300/80"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                          <span>
                            {msg.providerName
                              ? `Responding · ${msg.providerName}`
                              : 'Responding…'}
                          </span>
                        </div>
                      )}
                    </>
                  )}

                  {!msg.streaming && !msg.error && msg.content && (
                    <div className="mt-3 flex items-center flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopyClick(msg)}
                        aria-label="Copy response"
                        title="Copy response"
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      {isLast && (
                        <>
                          <button
                            type="button"
                            onClick={onContinueByVoice}
                            aria-label="Continue this conversation by voice"
                            title="Continue by live voice"
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <AudioLines className="w-3.5 h-3.5" />
                            <span>Voice</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onRegenerate(msg.id)}
                            disabled={isStreaming}
                            aria-label="Regenerate response"
                            title="Regenerate response"
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Regenerate</span>
                          </button>
                        </>
                      )}

                      {msg.providerName && msg.providerModel ? (
                        <span
                          data-testid="message-provider-meta"
                          title={[
                            `Provider: ${msg.providerName}`,
                            `Model: ${msg.providerModel}`,
                            msg.providerModelSource === 'api_response'
                              ? 'Source: API response metadata'
                              : msg.providerModelSource === 'configured'
                                ? 'Source: Router configuration'
                                : null,
                            typeof msg.responseTimeMs === 'number'
                              ? `Response time: ${msg.responseTimeMs}ms`
                              : null,
                            msg.fallbackUsed && msg.fallbackReason
                              ? `Fallback reason: ${msg.fallbackReason}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join('\n')}
                          className={`ml-auto text-[10.5px] font-mono truncate max-w-full ${
                            msg.fallbackUsed
                              ? 'text-amber-700/90 dark:text-amber-300/90'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {msg.fallbackUsed ? 'Fallback · ' : ''}
                          {msg.providerName} · {msg.providerModel}
                          {typeof msg.responseTimeMs === 'number'
                            ? ` · ${
                                msg.responseTimeMs >= 1000
                                  ? `${(msg.responseTimeMs / 1000).toFixed(1)}s`
                                  : `${msg.responseTimeMs}ms`
                              }`
                            : ''}
                        </span>
                      ) : (
                        <span
                          data-testid="message-provider-meta"
                          className="ml-auto text-[10.5px] font-mono text-slate-400 dark:text-slate-500"
                        >
                          Provider information unavailable
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {showJumpButton && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Scroll to latest message"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium nova-glass text-slate-800 dark:text-slate-100 shadow-lg hover:scale-[1.03] transition-transform cursor-pointer"
        >
          <ArrowDown className="w-3.5 h-3.5" />
          <span>Latest</span>
        </button>
      )}
    </div>
  );
}
