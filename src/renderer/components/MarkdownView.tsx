import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
  thinking?: string;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function CodeBlock({ children, ...rest }: React.HTMLAttributes<HTMLPreElement>) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const raw = extractText(children);
    void navigator.clipboard.writeText(raw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="relative group">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#17181c] px-2 py-1 text-[11px] text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[#23252c] hover:text-zinc-100"
        title="Copy code"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <pre {...rest}>{children}</pre>
    </div>
  );
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content, thinking }) => {
  const [showThinking, setShowThinking] = useState(false);

  return (
    <div className="space-y-3">
      {thinking && thinking.trim().length > 0 && (
        <div className="rounded-lg border border-white/8 bg-[#17181c]">
          <button
            type="button"
            onClick={() => setShowThinking((v) => !v)}
            className="flex w-full items-center gap-1.5 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            {showThinking ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>Reasoning trace</span>
          </button>
          {showThinking && (
            <div className="border-t border-white/8 px-3 py-2 text-xs leading-relaxed text-zinc-400 whitespace-pre-wrap select-text max-h-44 overflow-y-auto">
              {thinking}
            </div>
          )}
        </div>
      )}

      <div className="ninja-markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex, rehypeHighlight]}
          components={{
            pre: CodeBlock,
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    </div>
  );
};
