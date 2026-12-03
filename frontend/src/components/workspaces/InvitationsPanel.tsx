"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import Button from "@/components/ui/Button";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";
import type { WorkspaceInvitation } from "@/types/workspace";

/** Pending invitations for the signed-in user, with accept/decline. */
export default function InvitationsPanel({ onAccepted }: { onAccepted: () => void }) {
  const [invites, setInvites] = useState<WorkspaceInvitation[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get("/workspaces/invitations").then(({ data }) => setInvites(data.invitations)).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const respond = async (invite: WorkspaceInvitation, action: "accept" | "decline") => {
    setBusy(invite.id);
    try {
      await api.post(`/workspaces/invitations/${invite.id}/${action}`);
      setInvites((list) => list.filter((i) => i.id !== invite.id));
      if (action === "accept") {
        toast.success(`You joined ${invite.workspace.name}`);
        onAccepted();
      }
    } catch (err: any) {
      toast.error("Could not respond", err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  if (invites.length === 0) return null;
  return (
    <section className="space-y-3 rounded-[2rem] border border-brand-200 bg-brand-50/40 p-6">
      <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-[var(--ink)]"><Mail size={16} /> Invitations</h2>
      {invites.map((i) => (
        <div key={i.id} className="flex flex-col gap-3 rounded-xl bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--ink)]">
            <span className="font-semibold">{i.workspace.user.name}</span> invited you to <span className="font-semibold">{i.workspace.name}</span> as {i.role === "EDITOR" ? "an editor" : "a viewer"}.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => respond(i, "decline")}>Decline</Button>
            <Button size="sm" loading={busy === i.id} onClick={() => respond(i, "accept")}>Accept</Button>
          </div>
        </div>
      ))}
    </section>
  );
}
