import type { ChatMessageInput } from './types.ts';

export const DEFAULT_MAX_CONTEXT_MESSAGES = 24;
export const DEFAULT_MAX_CONTEXT_CHARS = 42_000;

/**
 * Trim conversation history cleanly while always preserving the latest user message,
 * avoiding unlimited payload growth and avoiding duplicate consecutive user messages.
 */
export function trimConversationContext(
  messages: ChatMessageInput[],
  maxMessages = DEFAULT_MAX_CONTEXT_MESSAGES,
  maxChars = DEFAULT_MAX_CONTEXT_CHARS
): ChatMessageInput[] {
  const valid = messages.filter(
    (m) => m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0
  );
  if (valid.length === 0) return [];

  // Prevent accidental trailing duplicate user turn (same text consecutively)
  const deduped: ChatMessageInput[] = [];
  for (const m of valid) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.role === 'user' &&
      m.role === 'user' &&
      prev.content.trim() === m.content.trim() &&
      (prev.attachments?.length ?? 0) === 0 &&
      (m.attachments?.length ?? 0) === 0
    ) {
      continue;
    }
    deduped.push(m);
  }

  const recent = deduped.slice(-Math.max(1, maxMessages));
  const selected: ChatMessageInput[] = [];
  let charTotal = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const msg = recent[i];
    const msgChars =
      msg.content.length +
      (msg.attachments?.reduce((sum, a) => sum + (a.textContent?.length ?? 0), 0) ?? 0);

    // Always keep the final user message even if large
    if (selected.length > 0 && charTotal + msgChars > maxChars) {
      break;
    }
    selected.unshift(msg);
    charTotal += msgChars;
  }

  return selected;
}

/**
 * Build OpenAI-compatible chat messages (used by Groq and OpenRouter) with
 * consistent system instructions, preserved roles, and safe attachment handling.
 */
export function toOpenAiMessages(
  messages: ChatMessageInput[],
  systemInstruction: string,
  supportsVision: boolean
): Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }> {
  const trimmed = trimConversationContext(messages);
  const out: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }> = [];

  if (systemInstruction.trim()) {
    out.push({ role: 'system', content: systemInstruction.trim() });
  }

  for (const msg of trimmed) {
    const atts = msg.attachments ?? [];
    if (msg.role === 'assistant') {
      out.push({ role: 'assistant', content: msg.content });
      continue;
    }

    const textParts: string[] = [];
    if (msg.content.trim()) textParts.push(msg.content.trim());

    const imageBlocks: Array<{ type: 'image_url'; image_url: { url: string } }> = [];
    for (const att of atts) {
      if (att.kind === 'text' && att.textContent) {
        textParts.push(`[Attached file: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 20000)}\n\`\`\``);
      } else if (att.kind === 'image' && att.data && supportsVision) {
        imageBlocks.push({
          type: 'image_url',
          image_url: { url: `data:${att.mimeType};base64,${att.data}` },
        });
      } else if (att.kind === 'image') {
        textParts.push(`[Attached image "${att.name}" — current fallback model is text-only]`);
      } else if (att.kind === 'document') {
        textParts.push(`[Attached PDF document "${att.name}" — current fallback model cannot read raw PDFs]`);
      }
    }

    if (imageBlocks.length > 0) {
      const contentArray: Array<Record<string, unknown>> = [];
      if (textParts.length > 0) {
        contentArray.push({ type: 'text', text: textParts.join('\n\n') });
      }
      for (const img of imageBlocks) contentArray.push(img);
      out.push({ role: 'user', content: contentArray });
    } else {
      out.push({
        role: 'user',
        content: textParts.join('\n\n') || 'Please help with this request.',
      });
    }
  }

  return out;
}

/**
 * Build Gemini Interactions API input blocks preserving multimodal attachments.
 */
export function buildGeminiContentBlocks(message: ChatMessageInput): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const attachments = (message.attachments ?? []).slice(0, 5);
  const textFileSections: string[] = [];

  for (const att of attachments) {
    if (att.kind === 'image' && att.data) {
      blocks.push({ type: 'image', mime_type: att.mimeType, data: att.data });
    } else if (att.kind === 'document' && att.data) {
      blocks.push({ type: 'document', mime_type: att.mimeType, data: att.data });
    } else if (att.kind === 'text' && att.textContent) {
      textFileSections.push(`[Attached file: ${att.name}]\n\`\`\`\n${att.textContent}\n\`\`\``);
    }
  }

  const combinedText = [message.content?.trim() ?? '', ...textFileSections]
    .filter(Boolean)
    .join('\n\n');

  if (combinedText) {
    blocks.push({ type: 'text', text: combinedText.slice(0, 97_000) });
  } else if (blocks.length > 0) {
    blocks.push({ type: 'text', text: 'Please analyze the attached file(s).' });
  }

  return blocks;
}

export function toGeminiInteractionsInput(messages: ChatMessageInput[]): unknown {
  const trimmed = trimConversationContext(messages);
  if (trimmed.length === 1) {
    const blocks = buildGeminiContentBlocks(trimmed[0]);
    return blocks.length === 1 && blocks[0].type === 'text' ? blocks[0].text : blocks;
  }
  return trimmed.map((msg) => {
    if (msg.role === 'user') {
      return { type: 'user_input', content: buildGeminiContentBlocks(msg) };
    }
    return { type: 'model_output', content: [{ type: 'text', text: msg.content }] };
  });
}
