"use client";

import { Check, Copy, FileText, ThumbsDown, ThumbsUp } from "lucide-react";
import { Fragment, useState } from "react";
import { cn } from "@/lib/utils";
import type { Source } from "./SourceCard";
import { useChat } from "@/hooks/useChat";

interface Message {
  id: string;
  role: "user" | "ai";
  content: string;
  sources?: Source[];
  isStreaming?: boolean;
}

interface MessageBubbleProps {
  message: Message;
  activeSource?: Source | null;
  onSourceClick?: (source: Source, sources: Source[]) => void;
}

// Answers cite passages as "[1]" or "[Source 1]" (the context is labelled that way).
const CITATION = /\[(?:Source\s*)?(\d+)\]/gi;

function sameSource(a?: Source | null, b?: Source) {
  return !!a && !!b && a.documentId === b.documentId && a.page === b.page && a.excerpt === b.excerpt;
}

export default function MessageBubble({ message, activeSource, onSourceClick }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const { submitMessageFeedback } = useChat();
  const [rating, setRating] = useState<"positive" | "negative" | null>(null);
  const [copied, setCopied] = useState(false);
  const sources = message.sources ?? [];

  const handleFeedback = (isPositive: boolean) => {
    if (rating) return;
    setRating(isPositive ? "positive" : "negative");
    submitMessageFeedback(message.id, isPositive);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content.replace(CITATION, "")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const openSource = (index: number) => {
    const source = sources[index];
    if (source) onSourceClick?.(source, sources);
  };

  if (isUser) {
    return (
      <div className="mb-8 flex justify-end animate-fade-in">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[var(--paper)] px-4 py-2.5 text-[15px] leading-7 text-[var(--ink)]">
          {message.content}
        </div>
      </div>
    );
  }

  // Split the answer so citation markers become buttons that open their source.
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of message.content.matchAll(CITATION)) {
    const n = Number(match[1]);
    const start = match.index ?? 0;
    parts.push(message.content.slice(last, start));
    const source = sources[n - 1];
    if (source) {
      parts.push(
        <button
          key={`c${start}`}
          type="button"
          onClick={() => openSource(n - 1)}
          aria-label={`Open source ${n}: ${source.title}${source.page ? `, page ${source.page}` : ""}`}
          className={cn(
            "mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded px-1 align-middle text-[11px] font-semibold tabular-nums transition-colors",
            sameSource(activeSource, source)
              ? "bg-[var(--cite)] text-white"
              : "bg-[var(--cite-light)] text-[var(--cite-dark)] hover:bg-[#cdeee2]"
          )}
        >
          {n}
        </button>
      );
    } else {
      parts.push(match[0]);
    }
    last = start + match[0].length;
  }
  parts.push(message.content.slice(last));

  return (
    <div data-role="assistant" className="mb-10 animate-fade-in">
      <div data-answer className="whitespace-pre-wrap text-[15px] leading-7 text-[var(--ink)]">
        {parts.map((p, i) => (
          <Fragment key={i}>{p}</Fragment>
        ))}
        {message.isStreaming && <span className="streaming-cursor ml-1" />}
      </div>

      {!message.isStreaming && sources.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs text-[var(--ink-faint)]">Sources</p>
          <div className="flex flex-wrap gap-2">
            {sources.map((source, idx) => {
              const active = sameSource(activeSource, source);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => openSource(idx)}
                  title={source.excerpt}
                  className={cn(
                    "inline-flex max-w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                    active
                      ? "border-[var(--cite)] bg-[var(--cite-light)] text-[var(--ink)]"
                      : "border-[var(--rule)] text-[var(--ink-muted)] hover:border-[var(--slate-faint)] hover:text-[var(--ink)]"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 min-w-4 items-center justify-center rounded px-0.5 text-[10px] font-semibold tabular-nums",
                      active ? "bg-[var(--cite)] text-white" : "bg-[var(--cite-light)] text-[var(--cite-dark)]"
                    )}
                  >
                    {idx + 1}
                  </span>
                  <FileText size={12} className="shrink-0" />
                  <span className="max-w-[14rem] truncate">{source.title}</span>
                  {source.page !== undefined && <span className="shrink-0 tabular-nums">p. {source.page}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!message.isStreaming && (
        <div className="mt-3 flex items-center gap-1 text-[var(--ink-faint)]">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy answer"
            title="Copy answer"
            className="rounded-md p-1.5 transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)]"
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
          <button
            type="button"
            onClick={() => handleFeedback(true)}
            disabled={rating !== null}
            aria-label="Good answer"
            title="Good answer"
            className={cn(
              "rounded-md p-1.5 transition-colors",
              rating === "positive" ? "text-[var(--verified)]" : "hover:bg-[var(--paper)] hover:text-[var(--ink)]"
            )}
          >
            <ThumbsUp size={15} fill={rating === "positive" ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={() => handleFeedback(false)}
            disabled={rating !== null}
            aria-label="Bad answer"
            title="Bad answer"
            className={cn(
              "rounded-md p-1.5 transition-colors",
              rating === "negative" ? "text-red-600" : "hover:bg-[var(--paper)] hover:text-[var(--ink)]"
            )}
          >
            <ThumbsDown size={15} fill={rating === "negative" ? "currentColor" : "none"} />
          </button>
        </div>
      )}
    </div>
  );
}
