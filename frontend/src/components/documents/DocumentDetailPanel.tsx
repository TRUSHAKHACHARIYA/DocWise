"use client";

import { useEffect, useState } from "react";
import { ExternalLink, RotateCcw, Trash2, MessageSquare, AlertTriangle, Sparkles } from "lucide-react";
import CitedPoints, { type CitedPoint } from "@/components/documents/CitedPoints";
import Link from "next/link";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";
import { docKind, type UIDocument } from "@/types/document";

interface Props {
  document: UIDocument | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onReprocessed: () => void;
}

interface Detail {
  updatedAt: string;
  folder?: { id: string; name: string } | null;
  _count?: { chatSessions: number };
}

export default function DocumentDetailPanel({ document, onClose, onDelete, onReprocessed }: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState<"open" | "reprocess" | "summary" | null>(null);
  const [summary, setSummary] = useState<{ overview: string; keyPoints: CitedPoint[]; generatedAt: string } | null>(null);

  const docId = document?.id;
  useEffect(() => {
    setDetail(null);
    setSummary(null);
    if (!docId) return;
    api.get(`/documents/${docId}`).then((r) => setDetail(r.data.document)).catch(() => {});
    api.get(`/documents/${docId}/summary`).then((r) => setSummary(r.data.summary)).catch(() => {});
  }, [docId]);

  const summarize = async (refresh = false) => {
    if (!document) return;
    setBusy("summary");
    try {
      const { data } = await api.post(`/documents/${document.id}/summary`, { refresh });
      setSummary(data.summary);
    } catch (err: any) {
      toast.error("Could not summarise", err.response?.data?.message || err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  if (!document) return null;
  const kind = docKind(document);
  const canReprocess = document.isOwner && document.source === "file" && document.status !== "PROCESSING";

  const openFile = async () => {
    setBusy("open");
    // Open the tab synchronously so pop-up blockers allow it, then point it at the signed URL.
    const tab = window.open("", "_blank");
    try {
      const { data } = await api.get(`/documents/${document.id}/view`);
      const ALLOWED_HOSTS: string[] = []; // ACTION REQUIRED: Add your allowed hosts before merging
      const isSafeExternalUrl = (url: unknown, allowedHosts: string[]) => {
        if (!url) return false;
        try {
          const parsed = new URL(String(url).replace(/[\t\n\r]/g, ""));
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
          return allowedHosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith("." + h));
        } catch (e) {
          return false;
        }
      };
      if (!isSafeExternalUrl(data.url, ALLOWED_HOSTS)) throw new Error("Invalid document URL");
      if (tab) tab.location.href = data.url;
      else window.location.href = data.url;
    } catch (err: any) {
      tab?.close();
      toast.error("Could not open file", err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const reprocess = async () => {
    setBusy("reprocess");
    try {
      await api.post(`/documents/${document.id}/reprocess`);
      toast.success("Re-processing started", "The document will be ready in a minute or two.");
      onReprocessed();
      onClose();
    } catch (err: any) {
      toast.error("Could not re-process", err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const rows: [string, React.ReactNode][] = [
    ["Type", kind],
    ["Size", document.size],
    ["Pages", document.pageCount || "—"],
    ["Searchable sections", document.chunkCount || "—"],
    ["Folder", detail?.folder?.name ?? document.folderName ?? "Unfiled"],
    ["Used in chats", detail?._count?.chatSessions ?? "—"],
    ["Uploaded", new Date(document.createdAt).toLocaleString()],
    ["Last updated", detail ? new Date(detail.updatedAt).toLocaleString() : "—"],
  ];

  return (
    <Modal
      isOpen={!!document}
      onClose={onClose}
      title={document.name}
      description={document.detailedStatus || undefined}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {document.isOwner ? (
            <Button variant="outline" size="sm" className="gap-2 text-red-600" onClick={() => { onDelete(document.id); onClose(); }}>
              <Trash2 size={16} /> Delete
            </Button>
          ) : (
            <span className="text-xs font-semibold text-[var(--slate)]">Shared by {document.ownerName ?? "a teammate"}</span>
          )}
          <div className="flex flex-wrap gap-2">
            {canReprocess && (
              <Button variant="outline" size="sm" className="gap-2" onClick={reprocess} loading={busy === "reprocess"}>
                <RotateCcw size={16} /> Re-process
              </Button>
            )}
            {document.source === "file" && (
              <Button variant="outline" size="sm" className="gap-2" onClick={openFile} loading={busy === "open"}>
                <ExternalLink size={16} /> Open file
              </Button>
            )}
            {document.status === "READY" && (
              <Link href="/chat">
                <Button size="sm" className="gap-2">
                  <MessageSquare size={16} /> Ask about it
                </Button>
              </Link>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <Badge variant={document.status === "READY" ? "success" : document.status === "PROCESSING" ? "warning" : "danger"}>
          {document.status}
        </Badge>
        {document.status === "FAILED" && document.errorReason && (
          <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span className="break-words">{document.errorReason}</span>
          </div>
        )}
        {document.status === "READY" && (
          <section className="rounded-lg border border-slate-100 bg-slate-50/60 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold text-[var(--slate)]">Summary</h4>
              {summary ? (
                <button type="button" onClick={() => summarize(true)} disabled={busy === "summary"} className="text-xs font-bold text-brand-600 hover:underline disabled:opacity-50">
                  {busy === "summary" ? "Regenerating…" : "Regenerate"}
                </button>
              ) : null}
            </div>
            {summary ? (
              <div className="space-y-3">
                <p className="text-sm leading-6 text-[var(--ink)]">{summary.overview}</p>
                <CitedPoints points={summary.keyPoints} />
              </div>
            ) : (
              <Button size="sm" variant="outline" className="gap-2" onClick={() => summarize(false)} loading={busy === "summary"}>
                <Sparkles size={16} /> Summarize with citations
              </Button>
            )}
          </section>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] font-bold text-[var(--slate-faint)]">{label}</dt>
              <dd className="font-semibold text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  );
}
