import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

function isSafeHref(href?: string): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  ) {
    return trimmed;
  }
  return undefined;
}

export function MarkdownView({ content }: { content: string }) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCode = async (codeText: string) => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopiedCode(codeText);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="usup-prose text-slate-800 dark:text-slate-200 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const safe = isSafeHref(href);
            if (!safe) return <span>{children}</span>;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          pre: ({ children }) => {
            let codeString = '';
            if (
              children &&
              typeof children === 'object' &&
              'props' in children &&
              children.props &&
              typeof (children.props as { children?: unknown }).children === 'string'
            ) {
              codeString = (children.props as { children: string }).children;
            }
            return (
              <div className="relative group my-3">
                {codeString && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(codeString)}
                    className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-slate-800/90 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
                    aria-label="Copy code"
                  >
                    {copiedCode === codeString ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
                <pre>{children}</pre>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
