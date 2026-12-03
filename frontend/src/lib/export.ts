// Export chats and comparisons, with their citations, as Markdown, Word or PDF.
// Everything runs in the browser: Word gets an HTML document it opens
// natively, and PDF uses a print-ready page with the browser's "Save as PDF".

export type ExportFormat = "markdown" | "word" | "pdf";

export interface ExportCitation {
  docName: string;
  page?: number;
  text: string;
}

export interface ExportSection {
  heading: string;
  /** Optional line under the heading, e.g. a timestamp. */
  meta?: string;
  body: string;
  citations?: ExportCitation[];
}

export interface ExportDocument {
  title: string;
  subtitle?: string;
  sections: ExportSection[];
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const citationLabel = (c: ExportCitation) => `${c.docName}${c.page ? `, p. ${c.page}` : ""}`;

export function toMarkdown(doc: ExportDocument): string {
  const out = [`# ${doc.title}`, ""];
  if (doc.subtitle) out.push(`_${doc.subtitle}_`, "");
  for (const s of doc.sections) {
    out.push(`## ${s.heading}`);
    if (s.meta) out.push(`_${s.meta}_`);
    out.push("", s.body.trim(), "");
    if (s.citations?.length) {
      out.push("**Sources**", "");
      s.citations.forEach((c, i) => out.push(`${i + 1}. ${citationLabel(c)}: > ${c.text.replace(/\s+/g, " ").trim()}`));
      out.push("");
    }
  }
  return out.join("\n");
}

export function toHtml(doc: ExportDocument): string {
  const paragraphs = (text: string) =>
    text.trim().split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  const sections = doc.sections.map((s) => `
    <section>
      <h2>${escapeHtml(s.heading)}</h2>
      ${s.meta ? `<p class="meta">${escapeHtml(s.meta)}</p>` : ""}
      ${paragraphs(s.body)}
      ${s.citations?.length ? `<h3>Sources</h3><ol>${s.citations.map((c) => `<li><strong>${escapeHtml(citationLabel(c))}</strong><blockquote>${escapeHtml(c.text.replace(/\s+/g, " ").trim())}</blockquote></li>`).join("")}</ol>` : ""}
    </section>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(doc.title)}</title>
<style>
  body { font-family: Georgia, "Times New Roman", serif; color: #1a1814; max-width: 760px; margin: 32px auto; line-height: 1.55; }
  h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 28px 0 4px; } h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: #8a6a5a; }
  .subtitle, .meta { color: #7a746c; font-size: 12px; margin: 0 0 10px; }
  blockquote { margin: 4px 0 10px; padding-left: 10px; border-left: 3px solid #c25b3a; color: #4a453f; font-size: 13px; }
  section { page-break-inside: avoid; }
</style></head><body>
<h1>${escapeHtml(doc.title)}</h1>${doc.subtitle ? `<p class="subtitle">${escapeHtml(doc.subtitle)}</p>` : ""}
${sections}
</body></html>`;
}

function download(content: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function safeFilename(name: string): string {
  return name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "docwise-export";
}

/** Returns false if the browser blocked the print window (PDF only). */
export function exportDocument(doc: ExportDocument, format: ExportFormat, baseName: string): boolean {
  const name = safeFilename(baseName);
  if (format === "markdown") {
    download(toMarkdown(doc), "text/markdown;charset=utf-8", `${name}.md`);
    return true;
  }
  if (format === "word") {
    // Word opens HTML saved with a .doc extension and the msword type.
    download("﻿" + toHtml(doc), "application/msword", `${name}.doc`);
    return true;
  }
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(toHtml(doc));
  win.document.close();
  win.focus();
  let printed = false;
  const printOnce = () => { if (!printed) { printed = true; win.print(); } };
  win.onload = printOnce;
  setTimeout(printOnce, 400);
  return true;
}
