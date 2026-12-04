"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import ExportMenu from "@/components/ui/ExportMenu";
import CitedPoints, { type CitedPoint } from "@/components/documents/CitedPoints";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";
import { exportDocument, type ExportFormat } from "@/lib/export";

interface Briefing {
  title: string;
  overview: string;
  sections: { heading: string; points: CitedPoint[] }[];
  documents: { id: string; name: string }[];
  generatedAt: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  documentIds: string[];
}

export default function BriefingModal({ isOpen, onClose, documentIds }: Props) {
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [briefing, setBriefing] = useState<Briefing | null>(null);

  const close = () => { setBriefing(null); setTopic(""); onClose(); };

  const generate = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/chat/briefing", { documentIds, topic: topic.trim() || undefined });
      setBriefing(data.briefing);
    } catch (err: any) {
      toast.error("Could not create briefing", err.response?.data?.message || err.response?.data?.error || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleExport = (format: ExportFormat) => {
    if (!briefing) return;
    const ok = exportDocument({
      title: briefing.title,
      subtitle: `Briefing on ${briefing.documents.map((d) => d.name).join(", ")}. Generated ${new Date(briefing.generatedAt).toLocaleString()}`,
      sections: [
        { heading: "Overview", body: briefing.overview },
        ...briefing.sections.map((s) => ({
          heading: s.heading,
          body: s.points.map((p) => `• ${p.text}`).join("\n"),
          citations: s.points.flatMap((p) => p.sources.map((c) => ({ docName: c.title, page: c.page, text: c.excerpt }))),
        })),
      ],
    }, format, `docwise-briefing-${briefing.title}`);
    if (!ok) toast.error("Pop-up blocked", "Allow pop-ups for this site to save as PDF.");
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={briefing ? briefing.title : `Briefing on ${documentIds.length} document${documentIds.length === 1 ? "" : "s"}`}
      description={briefing ? undefined : "A cited overview of the selected documents. Counts as one question."}
      footer={
        briefing ? (
          <div className="flex w-full justify-between gap-2">
            <Button variant="outline" size="sm" onClick={() => setBriefing(null)}>New briefing</Button>
            <ExportMenu onExport={handleExport} />
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <Button size="sm" className="gap-2" onClick={generate} loading={busy} disabled={documentIds.length === 0}>
              <Sparkles size={16} /> Create briefing
            </Button>
          </div>
        )
      }
    >
      {briefing ? (
        <div className="max-h-[60vh] space-y-6 overflow-y-auto pr-1">
          <p className="text-sm leading-6 text-slate-700">{briefing.overview}</p>
          {briefing.sections.map((s) => (
            <section key={s.heading}>
              <h4 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-500">{s.heading}</h4>
              <CitedPoints points={s.points} />
            </section>
          ))}
          {briefing.sections.length === 0 && <p className="text-sm text-slate-500">No cited findings were returned. Try a more specific topic.</p>}
        </div>
      ) : (
        <label className="block text-sm font-semibold text-slate-700">
          Topic (optional)
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={200}
            placeholder="e.g. termination, fees and liability"
            className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </label>
      )}
    </Modal>
  );
}
