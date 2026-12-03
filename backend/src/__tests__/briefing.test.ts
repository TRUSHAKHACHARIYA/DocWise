import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { llm } = vi.hoisted(() => ({ llm: vi.fn(async (..._a: unknown[]) => "") }));
vi.mock("../services/llm", () => ({ getSimpleLLMResponse: llm, getStreamingLLMResponse: vi.fn(), buildPrompt: vi.fn() }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";
import { spread } from "../services/briefing";

const app = buildApp();
let userId = "", token = "", otherToken = "", otherId = "", docA = "", docB = "";
const auth = (t = token) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `brief-${Date.now()}@example.com`, passwordHash: "x", name: "B", verifiedAt: new Date() } });
  const o = await prisma.user.create({ data: { email: `brief-o-${Date.now()}@example.com`, passwordHash: "x", name: "O", verifiedAt: new Date() } });
  userId = u.id; token = generateTokens(u.id, u.role).accessToken; otherId = o.id; otherToken = generateTokens(o.id, o.role).accessToken;
  docA = (await prisma.document.create({ data: { userId, name: "acme.pdf", s3Key: "users/x/a.pdf", sizeBytes: 1, mimeType: "application/pdf", status: "READY",
    chunks: { create: [
      { userId, text: "Term: 24 months from the Effective Date.", startIndex: 0, pageNumber: 1 },
      { userId, text: "Either party may terminate with 45 days written notice.", startIndex: 100, pageNumber: 2 },
    ] } } })).id;
  docB = (await prisma.document.create({ data: { userId, name: "globex.pdf", s3Key: "users/x/b.pdf", sizeBytes: 1, mimeType: "application/pdf", status: "READY",
    chunks: { create: [{ userId, text: "Termination requires 90 days notice.", startIndex: 0, pageNumber: 4 }] } } })).id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
  await app.close();
  await prisma.$disconnect();
});

describe("document summary", () => {
  it("cites real passages with pages, drops invented citation numbers, and caches", async () => {
    llm.mockResolvedValueOnce(JSON.stringify({
      overview: "A 24-month vendor agreement.",
      keyPoints: [{ text: "Lasts 24 months", sources: [1] }, { text: "45 days notice to terminate", sources: [2, 99] }],
    }));
    const first = await request(app.server).post(`/api/documents/${docA}/summary`).set(auth()).send({});
    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(first.body.summary.overview).toBe("A 24-month vendor agreement.");
    expect(first.body.summary.keyPoints[1].sources).toEqual([{ title: "acme.pdf", excerpt: "Either party may terminate with 45 days written notice.", page: 2, documentId: docA }]);
    // The model only saw numbered passages from this document:
    expect(String((llm.mock.calls[0][1] as any)[0].content)).toContain("[S2] (acme.pdf, p. 2)");

    const usageAfterFirst = (await request(app.server).get("/api/user/me").set(auth())).body.usage.questionsUsed;
    const second = await request(app.server).post(`/api/documents/${docA}/summary`).set(auth()).send({});
    expect(second.body.cached).toBe(true);
    expect(llm).toHaveBeenCalledTimes(1);
    expect((await request(app.server).get("/api/user/me").set(auth())).body.usage.questionsUsed).toBe(usageAfterFirst);
    expect((await request(app.server).get(`/api/documents/${docA}/summary`).set(auth())).body.summary.overview).toBe("A 24-month vendor agreement.");
  });

  it("falls back to the raw text if the model doesn't return JSON", async () => {
    llm.mockResolvedValueOnce("Plain text summary.");
    const res = await request(app.server).post(`/api/documents/${docB}/summary`).set(auth()).send({ refresh: true });
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ overview: "Plain text summary.", keyPoints: [] });
  });

  it("is private to the owner", async () => {
    expect((await request(app.server).post(`/api/documents/${docA}/summary`).set(auth(otherToken)).send({})).status).toBe(404);
  });
});

describe("briefing", () => {
  it("builds cited sections across documents", async () => {
    llm.mockResolvedValueOnce("```json\n" + JSON.stringify({
      title: "Termination terms",
      overview: "Notice periods differ.",
      sections: [{ heading: "Notice", points: [{ text: "Acme needs 45 days, Globex 90 days", sources: [2, 3] }] }, { heading: "Empty", points: [] }],
    }) + "\n```");
    const res = await request(app.server).post("/api/chat/briefing").set(auth()).send({ documentIds: [docA, docB], topic: "termination" });
    expect(res.status).toBe(200);
    expect(res.body.briefing.title).toBe("Termination terms");
    expect(res.body.briefing.sections).toHaveLength(1);
    expect(res.body.briefing.sections[0].points[0].sources.map((s: any) => s.title).sort()).toEqual(["acme.pdf", "globex.pdf"]);
    expect(res.body.briefing.documents).toHaveLength(2);
  });

  it("refuses documents the user doesn't own", async () => {
    const res = await request(app.server).post("/api/chat/briefing").set(auth(otherToken)).send({ documentIds: [docA] });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

describe("spread", () => {
  it("samples evenly and keeps short lists", () => {
    expect(spread([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(spread(Array.from({ length: 10 }, (_, i) => i), 5)).toEqual([0, 2, 4, 6, 8]);
  });
});
