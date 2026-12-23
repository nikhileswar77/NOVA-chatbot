import { isValidElement, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { isSafeUrl } from '../utils/chatHelpers';

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

function extractTextFromChildren(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromChildren).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

function CodeBlock({
  language,
  codeText,
  children,
}: {
  language: string;
  codeText: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E16]">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200/80 dark:border-white/8 bg-slate-100/80 dark:bg-white/[0.03]">
        <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${language || 'code'} snippet`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
        >
          {copied ? (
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
      </div>
      <div className="overflow-x-auto nova-scroll p-4">
        <pre className="m-0 text-[13px] leading-relaxed font-mono">{children}</pre>
      </div>
    </div>
  );
}

export function MarkdownRenderer({ content, streaming }: MarkdownRendererProps) {
  return (
    <div className="nova-prose text-slate-800 dark:text-slate-100 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a({ href, children }) {
            if (!isSafeUrl(href)) {
              return <span>{children}</span>;
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto nova-scroll my-3 rounded-xl border border-slate-200 dark:border-white/10">
                <table className="m-0">{children}</table>
              </div>
            );
          },
          pre({ children }) {
            const codeElement = isValidElement<{
              className?: string;
              children?: ReactNode;
            }>(children)
              ? children
              : null;
            const className = codeElement?.props?.className ?? '';
            const match = /language-([a-zA-Z0-9_+-]+)/.exec(className);
            const language = match?.[1] ?? '';
            const codeText = extractTextFromChildren(codeElement?.props?.children ?? children).replace(/\n$/, '');

            return (
              <CodeBlock language={language} codeText={codeText}>
                {children}
              </CodeBlock>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
      {streaming && <span className="nova-cursor" aria-hidden="true" />}
    </div>
  );
}
