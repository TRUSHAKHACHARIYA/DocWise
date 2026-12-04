"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

type CitationId = 1 | 2 | 3;

const citations: Record<CitationId, { clause: string; page: number }> = {
  1: { clause: "§ 12.3", page: 7 },
  2: { clause: "§ 12.4", page: 7 },
  3: { clause: "Exhibit B.2", page: 14 },
};

function Marker({
  id,
  active,
  onSelect,
}: {
  id: CitationId;
  active: boolean;
  onSelect: (id: CitationId) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      aria-pressed={active}
      aria-label={`Show source ${id}: ${citations[id].clause}, page ${citations[id].page}`}
      className={cn(
        "mx-0.5 inline-flex h-[1.35em] min-w-[1.35em] -translate-y-[0.1em] items-center justify-center rounded-[4px] px-1 align-middle font-sans text-[0.7em] font-semibold tabular-nums transition-colors",
        active
          ? "bg-[var(--cite)] text-white"
          : "bg-[var(--cite-light)] text-[var(--cite-dark)] hover:bg-[#d3daf8]"
      )}
    >
      {id}
    </button>
  );
}

function Passage({
  id,
  active,
  children,
}: {
  id: CitationId;
  active: CitationId;
  children: React.ReactNode;
}) {
  const isActive = id === active;
  return (
    <>
      <span className={cn("mark-cite", !isActive && "mark-cite-idle")}>{children}</span>
      {isActive && (
        <span aria-hidden="true" className="absolute -left-8 top-[0.3em] hidden h-5 w-5 items-center justify-center rounded-[4px] bg-[var(--cite)] font-sans text-[10px] font-semibold text-white sm:flex">
          {id}
        </span>
      )}
    </>
  );
}

export default function CitationDemo() {
  const [active, setActive] = useState<CitationId>(2);

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--rule)] bg-white shadow-[0_30px_80px_-40px_rgba(22,32,58,0.35)]">
      {/* Window bar */}
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-4 py-2.5 text-xs text-[var(--slate)]">
        <div className="flex items-center gap-2">
          <FileText size={14} className="text-[var(--slate-faint)]" />
          <span className="font-medium text-[var(--ink)]">Northwind MSA (2026).pdf</span>
          <span className="hidden text-[var(--slate-faint)] sm:inline">and 2 other documents</span>
        </div>
        <span className="tabular-nums">
          Showing page {citations[active].page}
        </span>
      </div>

      <div className="grid lg:grid-cols-[1.1fr_1fr]">
        {/* Document page */}
        <div className="border-b border-[var(--rule)] bg-[var(--paper)] p-4 sm:p-8 lg:border-b-0 lg:border-r">
          <div className="mx-auto max-w-[34rem] rounded-[3px] bg-white px-6 py-7 pl-10 shadow-[0_1px_3px_rgba(22,32,58,0.12)] sm:px-10 sm:pl-14">
            {active === 3 ? (
              <div className="font-display text-[15px] leading-[1.75] text-[var(--ink)]">
                <p className="mb-4 font-sans text-[13px] font-semibold text-[var(--ink)]">Exhibit B — Fee Schedule</p>
                <p className="mb-3 text-[var(--slate)]">
                  B.1 Annual platform fee: $24,000 payable quarterly in advance.
                </p>
                <p className="relative mb-3">
                  B.2{" "}
                  <Passage id={3} active={active}>
                    Early termination fee calculation: 50% of unpaid fees for the remaining contract period.
                  </Passage>
                </p>
                <p className="text-[var(--slate)]">
                  B.3 Fees exclude applicable taxes, which Customer shall pay in addition.
                </p>
              </div>
            ) : (
              <div className="font-display text-[15px] leading-[1.75] text-[var(--ink)]">
                <p className="mb-4 font-sans text-[13px] font-semibold text-[var(--ink)]">Section 12 — Term and Termination</p>
                <p className="mb-3 text-[var(--slate)]">
                  12.2 Renewal. The Agreement renews automatically for successive one (1) year periods unless
                  either party provides written notice of non-renewal at least ninety (90) days before the end of
                  the then-current term.
                </p>
                <p className="relative mb-3">
                  12.3 Termination for Convenience.{" "}
                  <Passage id={1} active={active}>
                    Either party may terminate this Agreement for convenience upon ninety (90) days prior written
                    notice to the other party.
                  </Passage>
                </p>
                <p className="relative mb-3">
                  12.4 Early Termination Fee. If Customer terminates for convenience before the end of an Initial
                  Term or Renewal Term,{" "}
                  <Passage id={2} active={active}>
                    Customer shall pay a pro-rated early termination fee equal to fifty percent (50%) of the
                    remaining fees for that term
                  </Passage>
                  , as detailed in Exhibit B.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Conversation */}
        <div className="flex flex-col p-5 sm:p-8">
          <div className="ml-auto max-w-[85%] rounded-lg bg-[var(--paper)] px-4 py-3 text-sm text-[var(--ink)]">
            Can we leave the Northwind contract early, and what would it cost us?
          </div>

          <div className="mt-6 text-[15px] leading-7 text-[var(--ink)]">
            <p>
              Yes. Either party can end the agreement for convenience with 90 days&apos; written notice
              <Marker id={1} active={active === 1} onSelect={setActive} />.
            </p>
            <p className="mt-3">
              Leaving before the current term ends triggers a fee of half the remaining fees for that term
              <Marker id={2} active={active === 2} onSelect={setActive} />, calculated on unpaid fees only
              <Marker id={3} active={active === 3} onSelect={setActive} />. With $24,000 a year billed
              quarterly, exiting after two quarters would cost about $6,000.
            </p>
          </div>

          <div className="mt-6 border-t border-[var(--rule)] pt-4">
            <p className="mb-2 text-xs text-[var(--slate)]">Sources</p>
            <ul className="space-y-1">
              {([1, 2, 3] as CitationId[]).map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => setActive(id)}
                    aria-pressed={active === id}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                      active === id ? "bg-[var(--cite-light)] text-[var(--ink)]" : "text-[var(--slate)] hover:bg-[var(--paper)]"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[10px] font-semibold",
                        active === id ? "bg-[var(--cite)] text-white" : "bg-[var(--cite-light)] text-[var(--cite-dark)]"
                      )}
                    >
                      {id}
                    </span>
                    <span className="font-medium">{citations[id].clause}</span>
                    <span className="ml-auto tabular-nums">p. {citations[id].page}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
