import { ReactNode } from "react";
import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";

const points = [
  "Ask across contracts, policies and reports at once",
  "Open the cited page beside every answer",
  "Compare two documents with a cited summary",
  "Audit log and role-based access for admins",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-[var(--paper)] lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[var(--ink)] p-12 text-white lg:flex">
        <Link href="/" aria-label="DocWise home" className="relative z-10">
          <Wordmark inverted />
        </Link>

        <div className="relative z-10 max-w-md">
          {/* A quoted clause, cited — the product in one glance. */}
          <figure className="rounded-lg bg-white p-6 text-[var(--ink)] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)]">
            <blockquote className="font-display text-[17px] leading-[1.7]">
              12.3 Termination for Convenience.{" "}
              <span className="mark-cite">
                Either party may terminate this Agreement upon ninety (90) days prior written notice.
              </span>
            </blockquote>
            <figcaption className="mt-4 flex items-center gap-2 border-t border-[var(--rule)] pt-3 text-xs text-[var(--slate)]">
              <span className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-[var(--cite)] text-[10px] font-semibold text-white">
                1
              </span>
              Northwind MSA, page 7
            </figcaption>
          </figure>

          <h1 className="mt-10 font-display text-4xl font-medium leading-tight">
            Answers you can check against the page.
          </h1>
        </div>

        <ul className="relative z-10 space-y-2.5 text-sm text-white/70">
          {points.map((point) => (
            <li key={point} className="flex items-center gap-3">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--highlight)]" />
              {point}
            </li>
          ))}
        </ul>
      </aside>

      <main className="flex items-center justify-center px-6 py-10 lg:px-12">
        <div className="w-full max-w-md">
          <Link href="/" aria-label="DocWise home" className="mb-8 inline-flex lg:hidden">
            <Wordmark />
          </Link>

          <div className="rounded-xl border border-[var(--rule)] bg-white p-8 shadow-[0_20px_50px_-35px_rgba(22,32,58,0.35)] sm:p-10">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
