import type { Attachment, Conversation } from '../types/nova';

export function getTimeGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Good night';
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function deriveConversationTitle(text: string, maxLength = 46): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New conversation';
  if (cleaned.length <= maxLength) return cleaned;
  const sliced = cleaned.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,:;.\-]+$/, '')}…`;
}

export interface ConversationGroup {
  label: string;
  items: Conversation[];
}

export function groupConversationsByDate(
  conversations: Conversation[],
  now: number = Date.now()
): ConversationGroup[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const yesterdayMs = todayMs - 86_400_000;
  const weekMs = todayMs - 6 * 86_400_000;

  const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);

  const buckets: Record<string, Conversation[]> = {
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Earlier: [],
  };

  for (const conv of sorted) {
    if (conv.updatedAt >= todayMs) {
      buckets.Today.push(conv);
    } else if (conv.updatedAt >= yesterdayMs) {
      buckets.Yesterday.push(conv);
    } else if (conv.updatedAt >= weekMs) {
      buckets['Previous 7 days'].push(conv);
    } else {
      buckets.Earlier.push(conv);
    }
  }

  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .replace(/^>\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function classifyAttachmentKind(
  fileName: string,
  mimeType: string
): 'image' | 'document' | 'text' | null {
  const mime = mimeType.toLowerCase();
  const ext = fileName.toLowerCase().split('.').pop() ?? '';

  if (['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'document';
  }

  const textExts = new Set([
    'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml',
    'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java',
    'kt', 'c', 'cpp', 'h', 'hpp', 'cs', 'php', 'swift', 'sql', 'sh', 'bash',
    'html', 'css', 'scss', 'toml', 'ini', 'env', 'log', 'svg',
  ]);
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    textExts.has(ext)
  ) {
    return 'text';
  }

  return null;
}

export function stripAttachmentsForPersistence(
  attachments?: Attachment[]
): Attachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((att) => ({
    id: att.id,
    name: att.name,
    mimeType: att.mimeType,
    size: att.size,
    kind: att.kind,
    // Keep small image thumbnails safely skipped if too large so localStorage never overflows
    ...(att.kind === 'image' && att.data && att.data.length < 180_000
      ? { data: att.data, previewUrl: `data:${att.mimeType};base64,${att.data}` }
      : {}),
    ...(att.kind === 'text' && att.textContent
      ? { textContent: att.textContent.slice(0, 12_000) }
      : {}),
  }));
}

export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function isSafeUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, 'https://example.com');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}
