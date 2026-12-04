"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCircle2, AlertTriangle, Users } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 30_000;

function timeAgo(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationBell() {
  const router = useRouter();
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/notifications");
      setItems(data.notifications);
      setUnread(data.unreadCount);
    } catch {
      // Not critical; try again on the next poll.
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      setUnread(0);
      setItems((list) => list.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() })));
      api.post("/notifications/read", {}).catch(() => {});
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative rounded-full p-2.5 text-[var(--ink-muted)] transition-colors hover:bg-[rgba(22,32,58,0.05)]"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-lg border border-[rgba(22,32,58,0.10)] bg-white shadow-xl">
          <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold text-[var(--slate)]">Notifications</div>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-[var(--slate)]">Nothing yet. You&apos;ll be told here when a document is ready.</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => { setOpen(false); if (n.link) router.push(n.link); }}
                    className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50", !n.readAt && "bg-brand-50/40")}
                  >
                    {n.type === "DOCUMENT_FAILED"
                      ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-500" />
                      : n.type === "WORKSPACE_INVITE"
                        ? <Users size={16} className="mt-0.5 shrink-0 text-brand-500" />
                        : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" />}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-800">{n.title}</span>
                      {n.body && <span className="line-clamp-2 block text-xs text-[var(--slate)]">{n.body}</span>}
                      <span className="mt-1 block text-[11px] text-[var(--slate-faint)]">{timeAgo(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
