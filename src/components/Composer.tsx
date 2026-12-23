import {
  useRef,
  useState,
  useEffect,
  type KeyboardEvent,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from 'react';
import {
  ArrowUp,
  FileText,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Square,
  VolumeX,
  X,
} from 'lucide-react';
import type { Attachment, NovaMode } from '../types/nova';
import { getModeDefinition } from '../config/modes';
import {
  classifyAttachmentKind,
  createId,
  formatFileSize,
} from '../utils/chatHelpers';

const MAX_FILE_BYTES = 7 * 1024 * 1024;
const MAX_ATTACHMENTS = 5;

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  attachments: Attachment[];
  onAddAttachments: (items: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSubmit: () => void;
  onStopStreaming: () => void;
  isStreaming: boolean;
  isVoiceActive: boolean;
  isSpeaking: boolean;
  onToggleVoice: () => void;
  onStopSpeaking: () => void;
  mode: NovaMode;
  enterToSend: boolean;
  placeholder?: string;
  compact?: boolean;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read text file'));
    reader.readAsText(file);
  });
}

export function Composer({
  value,
  onChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onSubmit,
  onStopStreaming,
  isStreaming,
  isVoiceActive,
  isSpeaking,
  onToggleVoice,
  onStopSpeaking,
  mode,
  enterToSend,
  placeholder,
  compact = false,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const modeDef = getModeDefinition(mode);
  const canSend = (value.trim().length > 0 || attachments.length > 0) && !isStreaming;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxH = compact ? 150 : 210;
    el.style.height = `${Math.min(el.scrollHeight, maxH)}px`;
  }, [value, compact]);

  const processFiles = async (fileList: FileList | File[]) => {
    setUploadError(null);
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = MAX_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      setUploadError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    const created: Attachment[] = [];

    for (const file of toProcess) {
      if (file.size > MAX_FILE_BYTES) {
        setUploadError(`"${file.name}" exceeds the 7 MB upload limit.`);
        continue;
      }

      const kind = classifyAttachmentKind(file.name, file.type);
      if (!kind) {
        setUploadError(
          `"${file.name}" isn't supported yet. Upload images (PNG, JPEG, WebP, GIF), PDFs, or text/code files.`
        );
        continue;
      }

      try {
        if (kind === 'image') {
          const base64 = await readFileAsBase64(file);
          const mimeType = file.type || 'image/png';
          created.push({
            id: createId('att'),
            name: file.name,
            mimeType,
            size: file.size,
            kind: 'image',
            data: base64,
            previewUrl: `data:${mimeType};base64,${base64}`,
          });
        } else if (kind === 'document') {
          const base64 = await readFileAsBase64(file);
          created.push({
            id: createId('att'),
            name: file.name,
            mimeType: 'application/pdf',
            size: file.size,
            kind: 'document',
            data: base64,
          });
        } else {
          const text = await readFileAsText(file);
          created.push({
            id: createId('att'),
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            kind: 'text',
            textContent: text.slice(0, 60000),
          });
        }
      } catch {
        setUploadError(`Could not read "${file.name}". Please try again.`);
      }
    }

    if (created.length > 0) {
      onAddAttachments(created);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && enterToSend) {
      e.preventDefault();
      if (canSend) onSubmit();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !enterToSend) {
      e.preventDefault();
      if (canSend) onSubmit();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      void processFiles(items);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="w-full">
      {uploadError && (
        <div
          role="alert"
          className="mb-2.5 flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/20"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            aria-label="Dismiss notice"
            className="shrink-0 text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative nova-glass rounded-2xl transition-all duration-200 ${
          isDragging
            ? 'ring-2 ring-blue-500/70 shadow-[0_0_40px_rgba(59,130,246,0.2)]'
            : isVoiceActive
              ? 'ring-1 ring-sky-400/50 shadow-[0_0_32px_rgba(56,189,248,0.16)]'
              : 'shadow-[0_12px_40px_rgba(0,0,0,0.08)] dark:shadow-[0_16px_48px_rgba(0,0,0,0.45)] focus-within:ring-1 focus-within:ring-blue-500/50'
        }`}
      >
        {/* Attachment previews */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2.5 px-4 pt-3.5 pb-1">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="group relative flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.04] pr-2 overflow-hidden"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="w-11 h-11 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-10 h-11 flex items-center justify-center bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 max-w-[140px] py-1">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {att.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatFileSize(att.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`Remove ${att.name}`}
                  className="ml-1 p-1 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Textarea */}
        <div className={compact ? 'px-4 pt-3 pb-2' : 'px-5 pt-4 pb-2.5'}>
          <label htmlFor="nova-composer-input" className="sr-only">
            Message NOVA AI
          </label>
          <textarea
            id="nova-composer-input"
            ref={textareaRef}
            rows={compact ? 1 : 2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder ?? modeDef.promptPlaceholder}
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none nova-scroll"
          />
        </div>

        {/* Action toolbar */}
        <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
          <div className="flex items-center gap-1">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,.json,.yaml,.yml,.xml,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.c,.cpp,.h,.cs,.html,.css,.sql,.sh,.log,application/pdf,text/*"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />

            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              aria-label="Upload image"
              title="Upload image"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <ImageIcon className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload file"
              title="Upload file (PDF, text, code)"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <Paperclip className="w-[18px] h-[18px]" />
            </button>

            {mode !== 'general' && (
              <span className="hidden sm:inline-block ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span aria-hidden="true" className="mr-1.5 opacity-40">·</span>
                {modeDef.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isSpeaking && (
              <button
                type="button"
                onClick={onStopSpeaking}
                aria-label="Stop speaking"
                title="Stop speaking"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium text-violet-700 dark:text-violet-300 bg-violet-100 dark:bg-violet-500/15 hover:bg-violet-200 dark:hover:bg-violet-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <VolumeX className="w-4 h-4" />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={isVoiceActive ? 'End live voice conversation' : 'Start live voice conversation'}
              title={isVoiceActive ? 'End live voice session' : 'Start real-time voice conversation'}
              className={`inline-flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer ${
                isVoiceActive
                  ? 'bg-sky-500 text-white shadow-[0_0_20px_rgba(14,165,233,0.45)]'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.07]'
              }`}
            >
              {isVoiceActive ? (
                <MicOff className="w-[18px] h-[18px]" />
              ) : (
                <Mic className="w-[18px] h-[18px]" />
              )}
            </button>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-950 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!canSend}
                aria-label="Send message"
                title="Send message"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 ${
                  canSend
                    ? 'bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-[0_6px_20px_rgba(59,130,246,0.35)] hover:brightness-110 cursor-pointer'
                    : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-400 dark:text-slate-600 cursor-not-allowed'
                }`}
              >
                <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.25} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
