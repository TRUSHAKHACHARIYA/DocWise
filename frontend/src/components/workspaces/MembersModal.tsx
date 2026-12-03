"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";
import type { Workspace, WorkspaceMember, WorkspaceRole } from "@/types/workspace";

interface Props {
  workspace: Workspace | null;
  currentUserId?: string;
  onClose: () => void;
  /** Called after leaving or a change that affects the workspace list. */
  onChanged: () => void;
}

export default function MembersModal({ workspace, currentUserId, onClose, onChanged }: Props) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [owner, setOwner] = useState<{ name: string; email: string } | null>(null);
  const [yourRole, setYourRole] = useState<WorkspaceRole | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"VIEWER" | "EDITOR">("VIEWER");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!workspace) return;
    try {
      const { data } = await api.get(`/workspaces/${workspace.id}/members`);
      setMembers(data.members);
      setOwner(data.owner);
      setYourRole(data.yourRole);
    } catch {
      toast.error("Could not load members");
    }
  }, [workspace]);

  useEffect(() => { setMembers([]); setEmail(""); load(); }, [load]);

  if (!workspace) return null;
  const isOwner = yourRole === "OWNER";
  const me = members.find((m) => m.user?.id === currentUserId);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/workspaces/${workspace.id}/members`, { email, role });
      toast.success("Invitation sent", data.emailSent ? `${email} will get an email.` : `${email} will see it after signing in (the email could not be sent).`);
      setEmail("");
      load();
    } catch (err: any) {
      toast.error("Could not invite", err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (m: WorkspaceMember, next: "VIEWER" | "EDITOR") => {
    try {
      await api.patch(`/workspaces/${workspace.id}/members/${m.id}`, { role: next });
      setMembers((list) => list.map((x) => (x.id === m.id ? { ...x, role: next } : x)));
    } catch (err: any) {
      toast.error("Could not change role", err.response?.data?.error || "Please try again.");
    }
  };

  const remove = async (m: WorkspaceMember, leaving = false) => {
    try {
      await api.delete(`/workspaces/${workspace.id}/members/${m.id}`);
      if (leaving) {
        toast.success(`You left ${workspace.name}`);
        onChanged();
        onClose();
      } else {
        setMembers((list) => list.filter((x) => x.id !== m.id));
        onChanged();
      }
    } catch (err: any) {
      toast.error("Could not remove", err.response?.data?.error || "Please try again.");
    }
  };

  return (
    <Modal isOpen={!!workspace} onClose={onClose} title={`${workspace.name}: members`}
      footer={<div className="flex w-full justify-end"><Button variant="outline" onClick={onClose}>Done</Button></div>}
      description="Members can read the documents in this workspace's folders and ask questions about them. Editors can also add folders and their own documents.">
      <div className="space-y-5">
        {isOwner && (
          <form onSubmit={invite} className="flex flex-col gap-2 sm:flex-row">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@company.com"
              aria-label="Email to invite" className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand-500/20" />
            <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as "VIEWER" | "EDITOR")} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="VIEWER">Viewer</option>
              <option value="EDITOR">Editor</option>
            </select>
            <Button type="submit" size="sm" className="gap-2" loading={busy}><UserPlus size={16} /> Invite</Button>
          </form>
        )}
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
          {owner && (
            <li className="flex items-center justify-between px-4 py-3 text-sm">
              <span><span className="font-semibold">{owner.name}</span> <span className="text-slate-400">{owner.email}</span></span>
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Owner</span>
            </li>
          )}
          {members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 truncate">
                <span className="font-semibold">{m.user?.name ?? m.email}</span>{" "}
                {m.user && <span className="text-slate-400">{m.email}</span>}
                {m.status === "PENDING" && <span className="ml-2 rounded bg-amber-50 px-1.5 text-[11px] font-bold text-amber-700">Invited</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {isOwner ? (
                  <>
                    <select aria-label={`Role for ${m.email}`} value={m.role} onChange={(e) => changeRole(m, e.target.value as "VIEWER" | "EDITOR")} className="rounded-lg border border-slate-200 px-2 py-1 text-xs">
                      <option value="VIEWER">Viewer</option>
                      <option value="EDITOR">Editor</option>
                    </select>
                    <button type="button" onClick={() => remove(m)} aria-label={m.status === "PENDING" ? `Cancel invitation for ${m.email}` : `Remove ${m.email}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 size={14} />
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-bold uppercase tracking-widest text-slate-500">{m.role === "EDITOR" ? "Editor" : "Viewer"}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
        {!isOwner && me && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" className="text-red-600" onClick={() => remove(me, true)}>Leave workspace</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
