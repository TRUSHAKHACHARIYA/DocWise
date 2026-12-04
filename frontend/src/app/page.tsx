import Link from "next/link";
import { Check } from "lucide-react";
import CitationDemo from "@/components/landing/CitationDemo";
import { LEGAL } from "@/lib/legal";
import Wordmark from "@/components/ui/Wordmark";

const steps = [
  {
    title: "Upload your documents",
    desc: "Add PDFs and Word files, including scanned ones. DocWise reads them in the background, so a 300-page agreement doesn't hold you up.",
  },
  {
    title: "Ask in plain language",
    desc: "Ask one document or the whole library at once. Answers stream in as they're written.",
  },
  {
    title: "Check the source",
    desc: "Click any citation to open the page beside the answer, with the passage highlighted.",
  },
];

const capabilities = [
  {
    title: "Ask across your whole library",
    desc: "Select the contracts, policies or reports you need and ask once. DocWise searches all of them and tells you which document each point came from.",
  },
  {
    title: "Read the answer next to the page",
    desc: "Your documents, the conversation and the PDF sit side by side. Citations jump to the exact passage, so checking a claim takes a click, not a search.",
  },
  {
    title: "Compare two versions",
    desc: "Pick two documents and get a cited summary of what changed — useful for redlines, policy revisions and competing vendor terms.",
  },
  {
    title: "Work with scanned PDFs",
    desc: "Image-only pages are run through OCR before indexing, so older signed copies are searchable too.",
  },
  {
    title: "Build on the API",
    desc: "Pro and Enterprise plans include API keys for querying your library from your own tools.",
  },
];

const questions = [
  { team: "Legal", q: "Which of our vendor agreements renew automatically in the next 90 days?" },
  { team: "Compliance", q: "Where does our retention policy conflict with the data processing addendum?" },
  { team: "Research", q: "What do these five reports say about pricing pressure in 2026?" },
  { team: "Due diligence", q: "List every change-of-control clause in the data room." },
  { team: "Operations", q: "What does the handbook say about approving overtime?" },
];

const governance = [
  { title: "Audit log", desc: "Logins, uploads and deletions are recorded for review." },
  { title: "Roles", desc: "Separate user and admin access, with admin analytics." },
  { title: "Private workspaces", desc: "Each account's documents are isolated from everyone else's." },
  { title: "Usage limits", desc: "Plan quotas for documents, questions and storage are enforced." },
  { title: "Full deletion", desc: "Deleting an account removes its files, search index and logs." },
];

const plans = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    desc: "For trying DocWise on a few documents.",
    features: ["3 documents", "20 questions a month", "Files up to 10 MB"],
    cta: "Start free",
    featured: false,
  },
  {
    name: "Starter",
    price: "$19",
    period: "a month",
    desc: "For individuals reviewing documents every week.",
    features: ["20 documents", "200 questions a month", "Email support"],
    cta: "Choose Starter",
    featured: false,
  },
  {
    name: "Pro",
    price: "$49",
    period: "a month",
    desc: "For teams working across a full library.",
    features: ["100 documents", "1,000 questions a month", "Questions across documents", "Document comparison", "API access"],
    cta: "Choose Pro",
    featured: true,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--paper)] text-[var(--ink)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>

      <nav className="sticky top-0 z-50 border-b border-[var(--rule)] bg-[rgba(246,247,249,0.9)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="DocWise home">
            <Wordmark />
          </Link>

          <div className="hidden items-center gap-8 text-sm text-[var(--slate)] md:flex">
            <a href="#how-it-works" className="hover:text-[var(--ink)]">How it works</a>
            <a href="#product" className="hover:text-[var(--ink)]">Product</a>
            <a href="#security" className="hover:text-[var(--ink)]">Security</a>
            <a href="#pricing" className="hover:text-[var(--ink)]">Pricing</a>
            <Link href="/docs" className="hover:text-[var(--ink)]">API</Link>
          </div>

          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-ghost">Log in</Link>
            <Link href="/register" className="btn-primary">Start free</Link>
          </div>
        </div>
      </nav>

      <main id="main">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-6 pb-20 pt-16 sm:pt-24">
          <div className="max-w-3xl">
            <h1 className="font-display text-[44px] font-medium leading-[1.04] tracking-[-0.02em] sm:text-[64px] lg:text-[76px]">
              Every answer points to the page it came from.
            </h1>
            <p className="mt-6 max-w-[38rem] text-lg leading-8 text-[var(--slate)]">
              DocWise reads your contracts, policies and reports, answers questions across all of them, and
              highlights the passage behind each claim. You check the source instead of taking the answer on trust.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn-primary px-5 py-3 text-[15px]">
                Start free
              </Link>
              <a href="#how-it-works" className="btn-secondary px-5 py-3 text-[15px]">
                See how it works
              </a>
              <span className="ml-1 text-sm text-[var(--slate)]">Free plan includes 3 documents.</span>
            </div>
          </div>

          <div className="mt-16">
            <CitationDemo />
            <p className="mt-3 text-sm text-[var(--slate)]">
              Click a numbered citation to see the passage it rests on. Sample contract shown.
            </p>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-[var(--rule)] bg-white">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <h2 className="max-w-xl font-display text-4xl font-medium leading-tight sm:text-5xl">
              From upload to a cited answer in three steps.
            </h2>
            <ol className="mt-14 grid gap-10 md:grid-cols-3 md:gap-8">
              {steps.map((step, i) => (
                <li key={step.title} className="border-t border-[var(--ink)] pt-5">
                  <span className="font-display text-2xl text-[var(--cite)] tabular-nums">{i + 1}</span>
                  <h3 className="mt-3 font-sans text-lg font-semibold tracking-normal">{step.title}</h3>
                  <p className="mt-2 max-w-sm leading-7 text-[var(--slate)]">{step.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Capabilities */}
        <section id="product" className="border-t border-[var(--rule)]">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-20 sm:py-24 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <h2 className="font-display text-4xl font-medium leading-tight sm:text-5xl">
                Built for documents people sign.
              </h2>
              <p className="mt-5 max-w-sm leading-7 text-[var(--slate)]">
                Contracts, policies and filings are read closely and argued over. DocWise is made for that kind of
                reading, not for skimming a single PDF.
              </p>
            </div>
            <dl className="divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
              {capabilities.map((item) => (
                <div key={item.title} className="grid gap-2 py-7 sm:grid-cols-[14rem_1fr] sm:gap-8">
                  <dt className="font-semibold">{item.title}</dt>
                  <dd className="leading-7 text-[var(--slate)]">{item.desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Questions teams ask */}
        <section className="border-t border-[var(--rule)] bg-white">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight sm:text-5xl">
              The questions teams bring to it.
            </h2>
            <ul className="mt-12">
              {questions.map((item) => (
                <li
                  key={item.q}
                  className="grid gap-1 border-t border-[var(--rule)] py-5 last:border-b sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-8"
                >
                  <span className="text-sm text-[var(--slate)]">{item.team}</span>
                  <span className="font-display text-2xl leading-snug sm:text-[28px]">{item.q}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Governance */}
        <section id="security" className="bg-[var(--ink)] text-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-20 sm:py-24 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <h2 className="font-display text-4xl font-medium leading-tight sm:text-5xl">
                A record of who saw what.
              </h2>
              <p className="mt-5 max-w-sm leading-7 text-white/65">
                Compliance-heavy teams need to show their work. DocWise keeps the controls admins ask about in the
                product, not in a roadmap.
              </p>
            </div>
            <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {governance.map((item) => (
                <div key={item.title} className="border-t border-white/20 pt-4">
                  <dt className="font-semibold">{item.title}</dt>
                  <dd className="mt-1.5 leading-7 text-white/65">{item.desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-t border-[var(--rule)]">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <h2 className="font-display text-4xl font-medium leading-tight sm:text-5xl">Pricing</h2>
              <p className="max-w-md text-[var(--slate)]">
                Start free. Upgrade when you need more documents or want to ask across several at once.
              </p>
            </div>

            <div className="mt-12 grid gap-4 lg:grid-cols-3">
              {plans.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col rounded-xl border p-7 ${
                    plan.featured
                      ? "border-[var(--ink)] bg-white shadow-[0_20px_50px_-30px_rgba(22,32,58,0.45)]"
                      : "border-[var(--rule)] bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-sans text-lg font-semibold tracking-normal">{plan.name}</h3>
                    {plan.featured && (
                      <span className="rounded-[4px] bg-[var(--highlight)] px-2 py-0.5 text-xs font-medium text-[var(--ink)]">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-[var(--slate)]">{plan.desc}</p>
                  <p className="mt-6 flex items-baseline gap-2">
                    <span className="font-display text-5xl font-medium tabular-nums">{plan.price}</span>
                    <span className="text-sm text-[var(--slate)]">{plan.period}</span>
                  </p>
                  <ul className="mt-6 flex-1 space-y-3 border-t border-[var(--rule)] pt-6 text-sm">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <Check size={16} className="mt-0.5 shrink-0 text-[var(--verified)]" aria-hidden="true" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/register"
                    className={`mt-8 w-full py-2.5 ${plan.featured ? "btn-primary" : "btn-secondary"}`}
                  >
                    {plan.cta}
                  </Link>
                </div>
              ))}
            </div>

            <p className="mt-6 text-sm text-[var(--slate)]">
              Need more seats, higher limits or a custom agreement? Enterprise plans are available —{" "}
              <a href={`mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent("DocWise Enterprise")}`} className="text-[var(--cite)] underline underline-offset-4">
                talk to us
              </a>
              .
            </p>
          </div>
        </section>

        {/* Closing */}
        <section className="border-t border-[var(--rule)] bg-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-6 py-20 sm:py-24 md:flex-row md:items-end md:justify-between">
            <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight sm:text-5xl">
              Bring one contract. Ask it the question you&apos;d ask a colleague.
            </h2>
            <div className="flex gap-3">
              <Link href="/register" className="btn-primary px-5 py-3 text-[15px]">Start free</Link>
              <Link href="/login" className="btn-secondary px-5 py-3 text-[15px]">Log in</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--rule)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 text-sm text-[var(--slate)] md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <Wordmark />
            <span>© {new Date().getFullYear()}</span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <a href="#product" className="hover:text-[var(--ink)]">Product</a>
            <a href="#security" className="hover:text-[var(--ink)]">Security</a>
            <a href="#pricing" className="hover:text-[var(--ink)]">Pricing</a>
            <Link href="/docs" className="hover:text-[var(--ink)]">API docs</Link>
            <Link href="/privacy" className="hover:text-[var(--ink)]">Privacy</Link>
            <Link href="/terms" className="hover:text-[var(--ink)]">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
