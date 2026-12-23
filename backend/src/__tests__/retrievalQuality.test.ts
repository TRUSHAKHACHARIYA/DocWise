import { readFileSync } from "fs";
import path from "path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// Measures whether the passage that holds the answer reaches the model, over
// the golden questions in evals/. Keyword search only: it is what remains when
// the embedding service is down, and needs no keys, so CI can run it.
// `npm run eval:live` measures the full product, including the AI's answers.
vi.mock("../modules/embeddings", () => ({ embedQuery: vi.fn(async () => { throw new Error("no embeddings in tests"); }) }));
vi.mock("../services/vectorStore", () => ({ queryVectors: vi.fn(async () => []) }));

import { retrieveRelevantChunks } from "../services/retriever";
import { chunkText } from "../modules/chunking/chunker.factory";
import { prisma } from "../utils/prisma";

const EVALS = path.join(__dirname, "../../evals");
type Golden = { id: string; document: string; question: string; evidence: string | null };
const golden: Golden[] = JSON.parse(readFileSync(path.join(EVALS, "golden_qa.json"), "utf8"));
const answerable = golden.filter((g) => g.evidence);
const flat = (text: string) => text.replace(/\s+/g, " ");

let userId: string;
beforeAll(async () => {
  userId = (await prisma.user.create({ data: { email: `retrieval-${Date.now()}@example.com`, passwordHash: "x", name: "R" } })).id;
  for (const name of new Set(golden.map((g) => g.document))) {
    const text = readFileSync(path.join(EVALS, "documents", `${name}.txt`), "utf8");
    const doc = await prisma.document.create({ data: { userId, name, s3Key: `x/${name}`, sizeBytes: 1, mimeType: "text/plain", status: "READY" } });
    // Small passages, so finding the right one among many is a real test.
    const chunks = chunkText(text, { maxChunkSize: 300, overlap: 60 });
    await prisma.chunk.createMany({ data: chunks.map((c) => ({ documentId: doc.id, userId, text: c.text, startIndex: c.startIndex })) });
  }
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

it("every golden question's evidence exists in its document", () => {
  for (const g of answerable) {
    expect(flat(readFileSync(path.join(EVALS, "documents", `${g.document}.txt`), "utf8")), g.id).toContain(g.evidence);
  }
});

it("finds the passage that holds the answer, searching all documents at once", async () => {
  const missed: string[] = [];
  for (const g of answerable) {
    const chunks = await retrieveRelevantChunks(userId, g.question);
    if (!chunks.some((c) => flat(c.text).includes(g.evidence!))) missed.push(g.id);
  }
  const rate = 1 - missed.length / answerable.length;
  process.stdout.write(`\nRetrieval: ${(rate * 100).toFixed(0)}% of ${answerable.length} questions; missed: ${missed.join(", ") || "none"}\n`);
  expect(rate).toBeGreaterThanOrEqual(0.85);
});
