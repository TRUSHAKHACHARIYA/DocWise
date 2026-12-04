import { describe, expect, it } from "vitest";
import { GENERIC_PROMPTS, SAMPLE_PROMPTS, suggestedPromptsFor } from "@/lib/onboarding";

describe("suggestedPromptsFor", () => {
  it("uses sample-specific questions only for the sample documents", () => {
    expect(suggestedPromptsFor(["Sample_MSA_Agreement.txt", "Sample_Security_Policy.txt"])).toBe(SAMPLE_PROMPTS);
  });

  it("uses generic questions for the user's own documents", () => {
    expect(suggestedPromptsFor(["Acme-Services-Agreement.pdf"])).toBe(GENERIC_PROMPTS);
    expect(suggestedPromptsFor(["Sample_MSA_Agreement.txt", "contract.pdf"])).toBe(GENERIC_PROMPTS);
    expect(suggestedPromptsFor([])).toBe(GENERIC_PROMPTS);
  });
});
