import { describe, expect, it } from "vitest";
import { safeFilename, toHtml, toMarkdown, type ExportDocument } from "../export";

const doc: ExportDocument = {
  title: "Termination terms",
  subtitle: "Exported from DocWise",
  sections: [
    { heading: "Question", body: "What notice is needed?" },
    {
      heading: "Answer",
      meta: "3 Dec 2026",
      body: "45 days written notice [Source 1].",
      citations: [{ docName: "acme.pdf", page: 2, text: "Either party may terminate\nwith 45 days written notice." }],
    },
  ],
};

describe("export", () => {
  it("writes Markdown with sources and page numbers", () => {
    const md = toMarkdown(doc);
    expect(md).toContain("# Termination terms");
    expect(md).toContain("## Answer");
    expect(md).toContain("**Sources**");
    expect(md).toContain("1. acme.pdf, p. 2: > Either party may terminate with 45 days written notice.");
  });

  it("writes HTML with sources and escapes document text", () => {
    const html = toHtml({ title: "<script>x</script>", sections: [{ heading: "A & B", body: "1 < 2", citations: [{ docName: "a.pdf", text: '"quoted" <b>' }] }] });
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain("A &amp; B");
    expect(html).toContain("1 &lt; 2");
    expect(html).toContain("&quot;quoted&quot; &lt;b&gt;");
    expect(html).toContain("<h3>Sources</h3>");
  });

  it("makes safe file names", () => {
    expect(safeFilename("docwise-Acme: MSA / v2?")).toBe("docwise-Acme-MSA-v2");
    expect(safeFilename("///")).toBe("docwise-export");
  });
});
