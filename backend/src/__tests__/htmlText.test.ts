import { describe, expect, it } from "vitest";
import { HtmlParser } from "../modules/ingestion/parsers/html.parser";
import { htmlToText } from "../utils/htmlText";

describe("reading HTML", () => {
  const page = `<html><head><title>Terms &amp; Fees</title><style>p{}</style></head><body><nav>Menu</nav>
    <main><h1>Fees</h1><p>The fee is <b>$5</b>.</p><p>Paid monthly.</p><script>steal()</script></main></body></html>`;

  it("keeps words in separate blocks apart and drops code", () => {
    const { title, main, body } = htmlToText(page, ["nav"]);
    expect(title).toBe("Terms & Fees");
    expect(main.split(/\n+/).map((l) => l.trim()).filter(Boolean)).toEqual(["Fees", "The fee is $5.", "Paid monthly."]);
    expect(body).not.toMatch(/Menu|steal|p\{\}/);
  });

  it("isn't stalled by an absurdly nested page", () => {
    const started = Date.now();
    expect(htmlToText("top" + "<div>".repeat(1_000_000)).body.trim()).toBe("top");
    expect(Date.now() - started).toBeLessThan(2000);
    expect(htmlToText("<div>".repeat(1000) + "deep").body.trim()).toBe("deep");
  });

  it("finds sections from headings", async () => {
    const parsed = await new HtmlParser().parse({ buffer: Buffer.from(page), fileName: "a.html", mimeType: "text/html" });
    expect(parsed.structure!.sections.at(-1)).toMatchObject({ title: "Fees", content: "The fee is $5.\nPaid monthly." });
  });
});
