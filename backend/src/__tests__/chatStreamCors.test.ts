import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

vi.mock("../services/vectorStore", () => ({ queryVectors: vi.fn(async () => []), upsertVectors: vi.fn(), deleteVectorsByDocumentId: vi.fn() }));
vi.mock("../modules/embeddings", () => ({ embedQuery: vi.fn(async () => [1, 0]), embedChunks: vi.fn(), embeddingProvider: {} }));
vi.mock("../services/llm", async (orig) => ({
  ...(await orig<typeof import("../services/llm")>()),
  getStreamingLLMResponse: vi.fn(async (_s: string, _m: unknown, reply: any) => {
    reply.raw.write(`data: ${JSON.stringify({ text: "45 days." })}\n\n`);
    return "45 days.";
  }),
}));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";

const app = buildApp();
let token = "", userId = "", sessionId = "";
const origin = "http://localhost:3000";

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `sse-${Date.now()}@example.com`, passwordHash: "x", name: "s", verifiedAt: new Date() } });
  userId = u.id;
  token = generateTokens(u.id, u.role).accessToken;
  const doc = await prisma.document.create({ data: { userId, name: "msa.pdf", s3Key: `users/${userId}/msa.pdf`, sizeBytes: 1, mimeType: "application/pdf", status: "READY",
    chunks: { create: [{ userId, text: "Termination requires 45 days notice.", startIndex: 0, pageNumber: 1 }] } } });
  sessionId = (await request(app.server).post("/api/chat").set({ Authorization: `Bearer ${token}` }).send({ documentIds: [doc.id] })).body.session.id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await app.close();
  await prisma.$disconnect();
});

describe("streamed chat answers", () => {
  it("include CORS headers so a frontend on another site can read them", async () => {
    const res = await request(app.server)
      .post(`/api/chat/${sessionId}/message`)
      .set({ Authorization: `Bearer ${token}`, Origin: origin })
      .send({ content: "What is the notice period?" });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.headers["access-control-allow-origin"]).toBe(origin);
    expect(res.text).toContain('"text":"45 days."');
    expect(res.text).toContain("[DONE]");
  });
});
