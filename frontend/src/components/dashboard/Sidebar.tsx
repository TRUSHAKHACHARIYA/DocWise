"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Files,
  MessageSquare,
  Settings,
  LogOut,
  Zap,
  GitCompare,
  FolderOpen,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useUsage } from "@/hooks/useUsage";
import { cn } from "@/lib/utils";
import Avatar from "@/components/ui/Avatar";
import Wordmark from "@/components/ui/Wordmark";
import { Progress } from "@/components/shadcn/progress";

// The three things people come to do, then the extras.
const primaryNav = [
  { name: "Home", href: "/dashboard", icon: LayoutDashboard },
  { name: "Documents", href: "/documents", icon: Files },
  { name: "Ask", href: "/chat", icon: MessageSquare },
];

const secondaryNav = [
  { name: "Compare documents", href: "/compare", icon: GitCompare },
  { name: "Workspaces", href: "/workspaces", icon: FolderOpen },
  { name: "Billing", href: "/billing", icon: Zap },
  { name: "Settings", href: "/settings", icon: Settings },
];

interface SidebarProps {
  /** Below the lg breakpoint the sidebar is a drawer; this controls it. */
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export default function Sidebar({ mobileOpen = false, onMobileClose }: SidebarProps) {
  const pathname = usePathname();
  const { logout, user } = useAuth();
  const { usage, questionPercentage } = useUsage();

  // Close the mobile drawer after navigating.
  useEffect(() => {
    onMobileClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const renderItem = (item: (typeof primaryNav)[number]) => {
    const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
    const Icon = item.icon;

    return (
      <Link
        key={item.href}
        href={item.href}
        className={cn(
          "relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
          isActive
            ? "bg-[var(--paper)] text-[var(--ink)] before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-[var(--cite)]"
            : "text-[var(--ink-muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
        )}
        aria-current={isActive ? "page" : undefined}
      >
        <Icon size={17} strokeWidth={1.75} className={cn(isActive ? "text-[var(--ink)]" : "text-[var(--ink-faint)]")} />
        <span>{item.name}</span>
      </Link>
    );
  };

  return (
    <>
    {mobileOpen && (
      <div
        className="fixed inset-0 z-[60] bg-black/40 lg:hidden"
        onClick={onMobileClose}
        aria-hidden="true"
      />
    )}
    <aside
      className={cn(
        "h-screen w-60 shrink-0 flex-col border-r border-[var(--rule)] bg-white lg:flex",
        mobileOpen ? "fixed inset-y-0 left-0 z-[70] flex" : "hidden"
      )}
    >
      <Link href="/dashboard" aria-label="DocWise dashboard" className="flex h-16 items-center border-b border-[var(--rule)] px-5">
        <Wordmark size="sm" />
      </Link>

      <nav className="flex-1 px-3 py-4">
        <div className="space-y-0.5">
          {primaryNav.map(renderItem)}
        </div>
        <div className="my-4 border-t border-[var(--rule)]" />
        <p className="mb-1.5 px-3 text-xs text-[var(--slate-faint)]">More</p>
        <div className="space-y-0.5">
          {secondaryNav.map(renderItem)}
        </div>

        <div className="mt-8 rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Questions this month</span>
            <span className="text-xs font-semibold tabular-nums text-[var(--ink)]">{questionPercentage}%</span>
          </div>
          <Progress value={questionPercentage} aria-label="Questions used this month" />
          <p className="mt-2 text-xs tabular-nums text-[var(--ink-muted)]">
            {usage?.questionsUsed || 0} / {usage?.questionsLimit || 20} questions
          </p>
          {(user?.plan === "FREE" || !user?.plan) && (
            <Link href="/billing" className="mt-3 block">
              <span className="btn-secondary w-full py-1.5 text-xs">Upgrade to Pro</span>
            </Link>
          )}
        </div>
      </nav>

      <div className="border-t border-[var(--rule)] px-3 py-3">
        <div className="mb-3 flex items-center gap-3 rounded-xl px-2 py-2">
          <Avatar name={user?.name} src={user?.avatarUrl} className="h-8 w-8 shrink-0 rounded-full bg-[var(--cite-light)] text-[var(--cite-dark)]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-[var(--ink)]">{user?.name || "User"}</p>
            <p className="truncate text-xs text-[var(--ink-faint)]">{user?.email || "user@example.com"}</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[var(--ink-muted)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)]"
        >
          <LogOut size={17} strokeWidth={1.75} />
          Sign out
        </button>
      </div>
    </aside>
    </>
  );
}
