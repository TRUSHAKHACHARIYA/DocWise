export interface SampleDocumentDef {
  path: string;
  filename: string;
}

export const SAMPLE_DOCUMENTS: SampleDocumentDef[] = [
  {
    path: "/samples/sample-msa.txt",
    filename: "Sample_MSA_Agreement.txt",
  },
  {
    path: "/samples/sample-security-policy.txt",
    filename: "Sample_Security_Policy.txt",
  },
];

// Questions that fit the bundled sample documents only.
export const SAMPLE_PROMPTS = [
  "What termination notice is required to exit the agreement early?",
  "What early termination fee applies under Exhibit B?",
  "Summarize vendor security obligations from the policy.",
  "How quickly must security incidents be reported?",
];

// Questions that make sense for any document.
export const GENERIC_PROMPTS = [
  "Summarize the key points of this document.",
  "What dates, deadlines or notice periods are mentioned?",
  "What amounts, fees or payment terms are listed?",
  "What obligations or risks should I know about?",
];

const SAMPLE_FILENAMES = new Set(SAMPLE_DOCUMENTS.map((s) => s.filename));

/** Sample-specific prompts only when every selected document is a sample. */
export function suggestedPromptsFor(selectedNames: string[]): string[] {
  return selectedNames.length > 0 && selectedNames.every((n) => SAMPLE_FILENAMES.has(n)) ? SAMPLE_PROMPTS : GENERIC_PROMPTS;
}

export async function fetchSampleFile(sample: SampleDocumentDef): Promise<File> {
  const response = await fetch(sample.path);

  if (!response.ok) {
    throw new Error(`Failed to load sample document: ${sample.filename}`);
  }

  const blob = await response.blob();
  return new File([blob], sample.filename, { type: "text/plain" });
}
