"use client";

import { useState } from "react";

export interface Citation {
  title: string;
  excerpt: string;
  page?: number;
  documentId?: string;
}

export interface CitedPoint {
  text: string;
  sources: Citation[];
}

/** A list of findings, each with numbered source chips that expand to the quoted passage. */
export default function CitedPoints({ points }: { points: CitedPoint[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!points.length) return null;
  return (
    <ul className="space-y-3">
      {points.map((p, i) => (
        <li key={i} className="text-sm leading-6 text-[var(--ink)]">
          <span>{p.text}</span>
          {p.sources.map((s, j) => {
            const key = `${i}-${j}`;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setOpen(open === key ? null : key)}
                title={`${s.title}${s.page ? `, page ${s.page}` : ""}`}
                className="ml-1 inline-flex items-center rounded-md bg-brand-50 px-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-100"
              >
                {j + 1}
              </button>
            );
          })}
          {p.sources.map((s, j) =>
            open === `${i}-${j}` ? (
              <blockquote key={j} className="mt-2 border-l-2 border-brand-400 pl-3 text-xs text-[var(--slate)]">
                <span className="mb-1 block font-bold text-slate-800">{s.title}{s.page ? `, p. ${s.page}` : ""}</span>
                {s.excerpt}
              </blockquote>
            ) : null,
          )}
        </li>
      ))}
    </ul>
  );
}
