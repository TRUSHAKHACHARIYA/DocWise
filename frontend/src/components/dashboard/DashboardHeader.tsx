"use client";

import { FormEvent, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Search } from "lucide-react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import NotificationBell from "@/components/dashboard/NotificationBell";

export default function DashboardHeader({ onMenuClick }: { onMenuClick?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/documents?q=${encodeURIComponent(q)}` : "/documents");
  };

  const titles: Record<string, string> = {
    dashboard: "Home",
    chat: "Ask",
    compare: "Compare documents",
    developer: "Developer settings",
  };

  const getPageTitle = () => {
    const segment = pathname.split("/").filter(Boolean).pop() || "dashboard";
    return titles[segment] ?? segment.charAt(0).toUpperCase() + segment.slice(1);
  };

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[var(--rule)] bg-[rgba(255,255,255,0.9)] px-6 backdrop-blur-md lg:px-8">
      <div className="flex items-center gap-4">
        <button
          onClick={onMenuClick}
          aria-label="Open navigation"
          className="rounded-md p-2 text-[var(--ink-muted)] transition-colors hover:bg-[rgba(22,32,58,0.05)] lg:hidden"
        >
          <Menu size={18} />
        </button>
        <div>
          <h1 className="font-display text-xl font-medium tracking-tight text-[var(--ink)]">
            {getPageTitle()}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <form
          onSubmit={handleSearch}
          role="search"
          className="hidden items-center gap-2 rounded-md border border-[var(--rule)] bg-[var(--paper)] px-3 py-1.5 focus-within:border-[var(--cite)] text-[13px] text-[var(--ink-faint)] md:flex"
        >
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documents..."
            aria-label="Search documents"
            className="w-44 border-none bg-transparent outline-none placeholder:text-[var(--ink-faint)]"
          />
        </form>
        <ThemeToggle />
        <NotificationBell />
      </div>
    </header>
  );
}
