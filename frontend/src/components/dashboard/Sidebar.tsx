"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  FolderOpen,
  GitCompare,
  Files,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  Zap,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useUsage } from "@/hooks/useUsage";
import { cn } from "@/lib/utils";
import Avatar from "@/components/ui/Avatar";
import { Progress } from "@/components/shadcn/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";

// A slim icon rail: the three things people come to do, then the extras.
// Account actions (usage, billing, settings, sign out) live in the avatar menu.
const primaryNav = [
  { name: "Home", href: "/dashboard", icon: LayoutDashboard },
  { name: "Documents", href: "/documents", icon: Files },
  { name: "Ask", href: "/chat", icon: MessageSquare },
];

const secondaryNav = [
  { name: "Compare", label: "Compare documents", href: "/compare", icon: GitCompare },
  { name: "Spaces", label: "Workspaces", href: "/workspaces", icon: FolderOpen },
];

interface SidebarProps {
  /** Below the lg breakpoint the sidebar is a drawer; this controls it. */
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export default function Sidebar({ mobileOpen = false, onMobileClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout, user } = useAuth();
  const { usage, questionPercentage } = useUsage();

  // Close the mobile drawer after navigating.
  useEffect(() => {
    onMobileClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const renderItem = (item: { name: string; label?: string; href: string; icon: typeof Files }) => {
    const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
    const Icon = item.icon;
    return (
      <Tooltip key={item.href}>
        <TooltipTrigger asChild>
          <Link
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            aria-label={item.label ?? item.name}
            className={cn(
              "group flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition-colors",
              isActive ? "text-[var(--ink)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            )}
          >
            <span
              className={cn(
                "flex h-9 w-11 items-center justify-center rounded-lg transition-colors",
                isActive ? "bg-[var(--cite-light)] text-[var(--cite-dark)]" : "group-hover:bg-[var(--paper)]"
              )}
            >
              <Icon size={19} strokeWidth={isActive ? 2 : 1.75} />
            </span>
            {item.name}
          </Link>
        </TooltipTrigger>
        {item.label && <TooltipContent side="right">{item.label}</TooltipContent>}
      </Tooltip>
    );
  };

  const isFree = user?.plan === "FREE" || !user?.plan;

  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] bg-black/40 lg:hidden" onClick={onMobileClose} aria-hidden="true" />
      )}
      <aside
        aria-label="Main navigation"
        className={cn(
          "h-screen w-[84px] shrink-0 flex-col items-center border-r border-[var(--rule)] bg-white lg:flex",
          mobileOpen ? "fixed inset-y-0 left-0 z-[70] flex" : "hidden"
        )}
      >
        <Link
          href="/dashboard"
          aria-label="DocWise home"
          className="flex h-16 w-full shrink-0 items-center justify-center border-b border-[var(--rule)]"
        >
          {/* The DocWise mark: a page with a highlighted line. */}
          <span aria-hidden="true" className="relative flex h-8 w-7 items-end rounded-[4px] border-[1.5px] border-[var(--ink)]">
            <span className="mb-2 ml-1 h-2 w-4 rounded-[1px] bg-[var(--highlight)]" />
          </span>
        </Link>

        <nav className="flex w-full flex-1 flex-col items-center gap-1 px-2 py-3">
          {primaryNav.map(renderItem)}
          <div className="my-2 h-px w-8 bg-[var(--rule)]" />
          {secondaryNav.map(renderItem)}
        </nav>

        <div className="flex w-full flex-col items-center px-2 pb-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Account menu"
                className="rounded-full p-0.5 outline-none ring-[var(--cite)] transition-shadow hover:ring-2 focus-visible:ring-2"
              >
                <Avatar
                  name={user?.name}
                  src={user?.avatarUrl}
                  className="h-9 w-9 rounded-full bg-[var(--cite-light)] text-[var(--cite-dark)]"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" sideOffset={12} className="w-64">
              <DropdownMenuLabel>
                <p className="truncate font-semibold">{user?.name || "Your account"}</p>
                <p className="truncate text-xs font-normal text-muted-foreground">{user?.email}</p>
              </DropdownMenuLabel>

              <div className="mx-2 mb-2 mt-1 rounded-md bg-[var(--paper)] p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Questions this month</span>
                  <span className="font-medium tabular-nums">
                    {usage?.questionsUsed ?? 0} / {usage?.questionsLimit ?? 20}
                  </span>
                </div>
                <Progress value={questionPercentage} aria-label="Questions used this month" />
              </div>

              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push("/billing")}>
                <Zap />
                {isFree ? "Upgrade plan" : "Billing"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => router.push("/settings")}>
                <Settings />
                Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={logout}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}
