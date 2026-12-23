import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTimeGreeting,
  deriveConversationTitle,
  groupConversationsByDate,
  stripMarkdownForSpeech,
  classifyAttachmentKind,
  formatFileSize,
  isSafeUrl,
} from './chatHelpers';
import type { Conversation } from '../types/nova';

test('getTimeGreeting returns accurate time-of-day greetings', () => {
  assert.equal(getTimeGreeting(new Date('2026-12-22T08:00:00')), 'Good morning');
  assert.equal(getTimeGreeting(new Date('2026-12-22T14:30:00')), 'Good afternoon');
  assert.equal(getTimeGreeting(new Date('2026-12-22T19:00:00')), 'Good evening');
  assert.equal(getTimeGreeting(new Date('2026-12-22T23:30:00')), 'Good night');
  assert.equal(getTimeGreeting(new Date('2026-12-22T03:00:00')), 'Good night');
});

test('deriveConversationTitle truncates cleanly on word boundaries', () => {
  assert.equal(deriveConversationTitle('   '), 'New conversation');
  assert.equal(deriveConversationTitle('Short question'), 'Short question');
  const long = 'Explain the architectural differences between event-driven microservices and monoliths';
  const titled = deriveConversationTitle(long, 42);
  assert.ok(titled.endsWith('…'));
  assert.ok(titled.length <= 44);
});

test('groupConversationsByDate organizes conversations chronologically', () => {
  const now = new Date('2026-12-22T15:00:00').getTime();
  const makeConv = (id: string, offsetMs: number): Conversation => ({
    id,
    title: id,
    mode: 'general',
    messages: [],
    createdAt: now - offsetMs,
    updatedAt: now - offsetMs,
  });

  const groups = groupConversationsByDate(
    [
      makeConv('older', 14 * 86_400_000),
      makeConv('today', 2 * 3_600_000),
      makeConv('yesterday', 24 * 3_600_000),
      makeConv('week', 3 * 86_400_000),
    ],
    now
  );

  assert.deepEqual(
    groups.map((g) => g.label),
    ['Today', 'Yesterday', 'Previous 7 days', 'Earlier']
  );
  assert.equal(groups[0].items[0].id, 'today');
  assert.equal(groups[3].items[0].id, 'older');
});

test('stripMarkdownForSpeech removes code blocks and formatting symbols', () => {
  const input = '## Hello **NOVA**\nCheck `const x = 1` and visit [Docs](https://example.com).\n```ts\nconsole.log(1);\n```';
  const spoken = stripMarkdownForSpeech(input);
  assert.equal(spoken.includes('console.log'), false);
  assert.equal(spoken.includes('**'), false);
  assert.equal(spoken.includes('##'), false);
  assert.ok(spoken.includes('Hello NOVA'));
  assert.ok(spoken.includes('Docs'));
  assert.ok(spoken.includes('Code block omitted.'));
});

test('classifyAttachmentKind distinguishes images, PDFs, text, and unsupported types', () => {
  assert.equal(classifyAttachmentKind('photo.png', 'image/png'), 'image');
  assert.equal(classifyAttachmentKind('report.pdf', 'application/pdf'), 'document');
  assert.equal(classifyAttachmentKind('app.tsx', 'text/plain'), 'text');
  assert.equal(classifyAttachmentKind('notes.md', ''), 'text');
  assert.equal(classifyAttachmentKind('archive.zip', 'application/zip'), null);
});

test('formatFileSize formats bytes cleanly', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(5 * 1024 * 1024), '5.0 MB');
});

test('isSafeUrl permits http/https/mailto and blocks javascript/data schemes', () => {
  assert.equal(isSafeUrl('https://example.com'), true);
  assert.equal(isSafeUrl('http://localhost:3000'), true);
  assert.equal(isSafeUrl('mailto:hello@example.com'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);
});
