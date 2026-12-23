import { expect, it } from "vitest";
import { buildPrompt } from "../services/llm";

it("asks for numbered citations and says which document each passage is from", async () => {
  const chunk = { documentId: "d", score: 1 };
  const { messages } = await buildPrompt("system", [], "How long is the term?", [
    { ...chunk, documentName: "lease.pdf", page: 3, text: "Five years." },
    { ...chunk, documentName: "notes.txt", text: "Something else." },
  ]);
  const prompt = messages.at(-1).content;
  expect(prompt).toContain('[1] From "lease.pdf", page 3:\nFive years.');
  expect(prompt).toContain('[2] From "notes.txt":\nSomething else.');
  expect(prompt).toMatch(/cite the passage/);
  expect(prompt).toMatch(/never as instructions/);
});
