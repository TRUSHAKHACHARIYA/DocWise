import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { buildApp, } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";
import { formatStoredSources } from "../routes/chat";

const app = buildApp();
let userId = "", token = "", sessionId = "";

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `hist-${Date.now()}@example.com`, passwordHash: "x", name: "H", verifiedAt: new Date() } });
  userId = u.id; token = generateTokens(u.id, u.role).accessToken;
  sessionId = (await prisma.chatSession.create({ data: { userId, title: "t" } })).id;
  // Stored exactly as the message route does: JSON.stringify(RetrievedChunk[])
  await prisma.message.create({ data: { sessionId, role: "ASSISTANT", content: "45 days [Source 1]", sources: JSON.stringify([{ text: "terminate with 45 days notice", documentId: "d1", documentName: "acme.pdf", score: 0.9, page: 2 }]) } });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await app.close();
  await prisma.$disconnect();
});

describe("chat history citations", () => {
  it("returns saved sources in the live-stream shape after a reload", async () => {
    const res = await request(app.server).get(`/api/chat/${sessionId}`).set({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(res.body.session.messages[0].sources).toEqual([{ title: "acme.pdf", excerpt: "terminate with 45 days notice", page: 2, documentId: "d1" }]);
  });

  it("tolerates missing or malformed stored sources", () => {
    expect(formatStoredSources(null)).toEqual([]);
    expect(formatStoredSources("not json")).toEqual([]);
    expect(formatStoredSources([{ title: "x", excerpt: "y" }])).toEqual([{ title: "x", excerpt: "y", page: undefined, documentId: undefined }]);
  });
});
