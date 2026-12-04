import Link from "next/link";
import { Check, FileSearch, FileUp, MessageSquareText } from "lucide-react";
import CitationDemo from "@/components/landing/CitationDemo";
import { LEGAL } from "@/lib/legal";
import Wordmark from "@/components/ui/Wordmark";

const steps = [
  {
    icon: FileUp,
    title: "Upload a document",
    desc: "PDF, Word, text, an image or a web page link.",
  },
  {
    icon: MessageSquareText,
    title: "Ask a question",
    desc: "Type it the way you'd ask a colleague.",
  },
  {
    icon: FileSearch,
    title: "Get an answer with its source",
    desc: "Click the number next to any sentence to see the line it came from.",
  },
];

const promises = [
  {
    title: "Answers come from your files",
    desc: "DocWise answers from the documents you upload. If they don't cover your question, it tells you instead of guessing.",
  },
  {
    title: "You can check every answer",
    desc: "Each point links to the page and passage it came from, highlighted, so you never have to take it on trust.",
  },
  {
    title: "Your documents stay yours",
    desc: "Files are private to your account. Delete your account and your files and their search index are removed too.",
  },
];

const plans = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    features: ["3 documents", "20 questions a month", "Files up to 10 MB"],
    cta: "Start free",
    featured: false,
  },
  {
    name: "Starter",
    price: "$19",
    period: "a month",
    features: ["20 documents", "200 questions a month", "Email support"],
    cta: "Choose Starter",
    featured: false,
  },
  {
    name: "Pro",
    price: "$49",
    period: "a month",
    features: ["100 documents", "1,000 questions a month", "Ask several documents at once", "Compare two documents", "API access"],
    cta: "Choose Pro",
    featured: true,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--paper)] text-[var(--ink)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <nav className="sticky top-0 z-50 border-b border-[var(--rule)] bg-[rgba(246,247,249,0.9)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="DocWise home">
            <Wordmark />
          </Link>

          <div className="hidden items-center gap-8 text-sm text-[var(--slate)] md:flex">
            <a href="#how-it-works" className="hover:text-[var(--ink)]">How it works</a>
            <a href="#pricing" className="hover:text-[var(--ink)]">Pricing</a>
          </div>

          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-ghost">Log in</Link>
            <Link href="/register" className="btn-primary">Start free</Link>
          </div>
        </div>
      </nav>

      <main id="main">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-6 pb-20 pt-16 text-center sm:pt-24">
          <h1 className="mx-auto max-w-3xl text-balance font-display text-[44px] font-medium leading-[1.05] tracking-[-0.02em] sm:text-[68px]">
            Upload a document. Ask it anything.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg leading-8 text-[var(--slate)]">
            DocWise reads your files and answers your questions about them, showing the exact line behind every answer.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="btn-primary px-6 py-3 text-[15px]">
              Start free
            </Link>
            <a href="#how-it-works" className="btn-secondary px-6 py-3 text-[15px]">
              See how it works
            </a>
          </div>
          <p className="mt-4 text-sm text-[var(--slate)]">Free for up to 3 documents.</p>

          <div className="mt-16 text-left">
            <CitationDemo />
            <p className="mt-3 text-center text-sm text-[var(--slate)]">
              Try it: click a number in the answer to see where it came from.
            </p>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-[var(--rule)] bg-white">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <h2 className="text-center font-display text-4xl font-medium leading-tight sm:text-5xl">How it works</h2>
            <ol className="mx-auto mt-14 grid max-w-5xl gap-10 md:grid-cols-3">
              {steps.map((step, i) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="text-center">
                    <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--cite-light)] text-[var(--cite)]">
                      <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <h3 className="mt-5 font-sans text-lg font-semibold tracking-normal">
                      <span className="tabular-nums text-[var(--slate)]">{i + 1}.</span> {step.title}
                    </h3>
                    <p className="mx-auto mt-2 max-w-xs leading-7 text-[var(--slate)]">{step.desc}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Why trust it */}
        <section className="border-t border-[var(--rule)]">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <h2 className="max-w-xl font-display text-4xl font-medium leading-tight sm:text-5xl">
              Answers you can trust, because you can check them.
            </h2>
            <div className="mt-12 grid gap-10 md:grid-cols-3">
              {promises.map((item) => (
                <div key={item.title}>
                  <span aria-hidden="true" className="block h-1.5 w-10 rounded-full bg-[var(--highlight)]" />
                  <h3 className="mt-4 font-sans text-lg font-semibold tracking-normal">{item.title}</h3>
                  <p className="mt-2 leading-7 text-[var(--slate)]">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-t border-[var(--rule)] bg-white">
          <div className="mx-auto max-w-6xl px-6 py-20 sm:py-24">
            <h2 className="text-center font-display text-4xl font-medium leading-tight sm:text-5xl">Simple pricing</h2>
            <p className="mt-4 text-center text-[var(--slate)]">Start free. Upgrade when you need more.</p>

            <div className="mx-auto mt-12 grid max-w-5xl gap-4 lg:grid-cols-3">
              {plans.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col rounded-xl border p-7 ${
                    plan.featured ? "border-[var(--ink)] shadow-[0_20px_50px_-30px_rgba(22,32,58,0.45)]" : "border-[var(--rule)]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-sans text-lg font-semibold tracking-normal">{plan.name}</h3>
                    {plan.featured && (
                      <span className="rounded-[4px] bg-[var(--highlight)] px-2 py-0.5 text-xs font-medium">Recommended</span>
                    )}
                  </div>
                  <p className="mt-5 flex items-baseline gap-2">
                    <span className="font-display text-5xl font-medium tabular-nums">{plan.price}</span>
                    <span className="text-sm text-[var(--slate)]">{plan.period}</span>
                  </p>
                  <ul className="mt-6 flex-1 space-y-3 text-sm">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <Check size={16} className="mt-0.5 shrink-0 text-[var(--verified)]" aria-hidden="true" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link href="/register" className={`mt-8 w-full py-2.5 ${plan.featured ? "btn-primary" : "btn-secondary"}`}>
                    {plan.cta}
                  </Link>
                </div>
              ))}
            </div>

            <p className="mt-6 text-center text-sm text-[var(--slate)]">
              Need more for a team?{" "}
              <a
                href={`mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent("DocWise Enterprise")}`}
                className="text-[var(--cite)] underline underline-offset-4"
              >
                Ask about Enterprise
              </a>
            </p>
          </div>
        </section>

        {/* Closing */}
        <section className="border-t border-[var(--rule)]">
          <div className="mx-auto max-w-6xl px-6 py-20 text-center sm:py-24">
            <h2 className="mx-auto max-w-2xl font-display text-4xl font-medium leading-tight sm:text-5xl">
              Have a document you need answers from?
            </h2>
            <Link href="/register" className="btn-primary mt-8 px-6 py-3 text-[15px]">
              Start free
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--rule)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 text-sm text-[var(--slate)] md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <Wordmark size="sm" />
            <span>© {new Date().getFullYear()}</span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <a href="#how-it-works" className="hover:text-[var(--ink)]">How it works</a>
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
