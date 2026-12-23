import { describe, expect, it } from "vitest";
import { citationPattern, citationPreview } from "../citationSearch";

describe("finding a cited passage in a PDF", () => {
  it("matches across line ends, where the PDF text has no space", () => {
    const pattern = citationPattern('Master Services Agreement\nBetween Acme Corp ("Client")');
    expect('1Master Services AgreementBetween Acme Corp ("Client") and'.match(pattern!)).toHaveLength(1);
  });
  it("treats symbols in the passage as text", () => {
    expect("costs $5.00 (net)".match(citationPattern("$5.00 (net)")!)).toHaveLength(1);
    expect("costs $5x00 (net)".match(citationPattern("$5.00 (net)")!)).toBeNull();
  });
  it("uses only the start of a long passage, and nothing for an empty one", () => {
    expect(citationPreview(Array(50).fill("word").join(" ")).split(" ")).toHaveLength(12);
    expect(citationPreview('"Short passage..."')).toBe("Short passage");
    expect(citationPattern("  ")).toBeNull();
  });
});
