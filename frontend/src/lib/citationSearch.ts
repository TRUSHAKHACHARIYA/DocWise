const MAX_WORDS = 12;

/** The start of a cited passage, as plain text. */
export function citationPreview(excerpt?: string): string {
  return (excerpt ?? "")
    .trim()
    .replace(/^["'“]+|(?:["'”]|\.\.\.|…)+$/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_WORDS)
    .join(" ");
}

/**
 * Finds that text in a PDF. The PDF's text has no space where a line ends
 * ("AgreementBetween"), so spaces between words are optional.
 */
export function citationPattern(excerpt?: string): RegExp | null {
  const preview = citationPreview(excerpt);
  if (!preview) return null;
  const words = preview.split(" ").map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // The search plugin loops until there are no more matches, so "g" is required.
  return new RegExp(words.join("\\s*"), "gi");
}
