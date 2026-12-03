"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileText, FileType, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ExportFormat } from "@/lib/export";

interface Props {
  onExport: (format: ExportFormat) => void;
  disabled?: boolean;
  label?: string;
  /** Small badge shown on the button, e.g. "PRO" when the plan doesn't include export. */
  badge?: string;
  className?: string;
}

const OPTIONS: { format: ExportFormat; label: string; hint: string; icon: typeof FileText }[] = [
  { format: "pdf", label: "PDF", hint: "Print or save as PDF", icon: Printer },
  { format: "word", label: "Word", hint: ".doc for Microsoft Word", icon: FileType },
  { format: "markdown", label: "Markdown", hint: ".md text file", icon: FileText },
];

export default function ExportMenu({ onExport, disabled, label = "Export", badge, className }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-xl border border-[rgba(26,24,20,0.10)] bg-white px-3 py-2 text-[10px] font-black uppercase tracking-widest text-[var(--ink-muted)] transition-colors hover:bg-[var(--cream)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Download size={14} />
        {label}
        {badge && <span className="ml-1 rounded-sm bg-amber-100 px-1 text-[8px] text-amber-700">{badge}</span>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-2xl border border-[rgba(26,24,20,0.10)] bg-white shadow-xl">
          {OPTIONS.map(({ format, label: l, hint, icon: Icon }) => (
            <button
              key={format}
              role="menuitem"
              type="button"
              onClick={() => { setOpen(false); onExport(format); }}
              className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--cream)]"
            >
              <Icon size={16} className="mt-0.5 text-[var(--rust)]" />
              <span>
                <span className="block text-sm font-bold text-[var(--ink)]">{l}</span>
                <span className="block text-xs text-[var(--ink-faint)]">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
