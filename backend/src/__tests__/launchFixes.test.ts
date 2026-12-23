import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const m = vi.hoisted(() => ({
  add: vi.fn(),
  buildPrompt: vi.fn(),
  stream: vi.fn(),
  sendVerificationEmail: vi.fn(async (..._a: unknown[]) => ({ messageId: "x" })),
  queryVectors: vi.fn(async (..._a: unknown[]) => [] as any[]),
}));
vi.mock("../services/queue", () => ({ ingestionQueue: { add: m.add } }));
vi.mock("../services/fileStorage", () => ({ uploadFile: vi.fn(async () => ({ key: "users/x/documents/f.txt" })), getFileUrl: vi.fn(async (k: string) => `https://signed/${k}`), deleteFile: vi.fn(async () => {}), getAvatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), downloadFile: vi.fn() }));
vi.mock("../services/vectorStore", () => ({ queryVectors: m.queryVectors, upsertVectors: vi.fn(), deleteVectorsByDocumentId: vi.fn(async () => {}) }));
vi.mock("../modules/embeddings", () => ({ embedQuery: vi.fn(async () => [1, 0]), embedChunks: vi.fn(async (c: string[]) => c.map(() => [1, 0])), embeddingProvider: {} }));
vi.mock("../services/email", () => ({ sendVerificationEmail: m.sendVerificationEmail, sendPasswordResetEmail: vi.fn(), sendNotificationEmail: vi.fn(), sendWorkspaceInviteEmail: vi.fn() }));
vi.mock("../services/llm", () => ({ buildPrompt: m.buildPrompt, getStreamingLLMResponse: m.stream, getSimpleLLMResponse: vi.fn() }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens, hashPassword } from "../utils/auth";
import { getEffectiveLimits } from "../services/usage";
import { retrieveRelevantChunks } from "../services/retriever";
import { processTextIngestion } from "../modules/ingestion/ingestion.service";

const app = buildApp();
const tag = `launch-${Date.now()}`;
let n = 0;
let user: { id: string; email: string; auth: { Authorization: string } };
const api = () => request(app.server);

beforeAll(async () => { await app.ready(); });
beforeEach(async () => {
  m.add.mockReset().mockResolvedValue({ id: "job" });
  m.buildPrompt.mockReset().mockResolvedValue({ messages: [] });
  m.stream.mockReset().mockResolvedValue("An answer.");
  const email = `${tag}-${n++}@example.com`;
  const u = await prisma.user.create({ data: { email, passwordHash: await hashPassword("password123"), name: "Tester", verifiedAt: new Date() } });
  user = { id: u.id, email, auth: { Authorization: `Bearer ${generateTokens(u.id, u.role).accessToken}` } };
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: tag, mode: "insensitive" } } });
  await app.close();
  await prisma.$disconnect();
});

const makeDoc = (data: object = {}) => prisma.document.create({ data: { userId: user.id, name: "a.txt", s3Key: `users/${user.id}/a.txt`, sizeBytes: 10, mimeType: "text/plain", status: "READY", ...data } });
const upload = (body = "hello") => api().post("/api/documents/upload").set(user.auth).attach("file", Buffer.from(body), { filename: "n.txt", contentType: "text/plain" });

describe("account", () => {
  it("never returns the password hash or API key hashes", async () => {
    const profile = await api().patch("/api/user/profile").set(user.auth).send({ name: "New Name" });
    expect(profile.body.user).toEqual({ id: user.id, email: user.email, name: "New Name", plan: "FREE", role: "USER" });
    await prisma.apiKey.create({ data: { userId: user.id, name: "k", keyHash: `${tag}-hash` } });
    for (const path of ["/api/keys", "/api/user/api-keys"]) {
      const res = await api().get(path).set(user.auth);
      expect(res.body.keys).toHaveLength(1);
      expect(JSON.stringify(res.body)).not.toContain("ash");
    }
  });

  it("treats email addresses as case-insensitive, including older mixed-case accounts", async () => {
    const mixed = `${tag}-Mixed@Example.com`;
    await prisma.user.create({ data: { email: mixed, passwordHash: await hashPassword("password123"), name: "Old" } });
    const login = await api().post("/api/auth/login").send({ email: mixed.toLowerCase(), password: "password123" });
    expect(login.status).toBe(200);
    const again = await api().post("/api/auth/register").send({ email: mixed.toUpperCase(), password: "password123", name: "Dup" });
    expect(again.status).toBe(400);

    const created = await api().post("/api/auth/register").send({ email: `${tag}-NEW@Example.com`, password: "password123", name: "New" });
    expect(created.body.user.email).toBe(`${tag}-new@example.com`);
  });

  it("doesn't treat _ in an address as a wildcard", async () => {
    await prisma.user.create({ data: { email: `${tag}-aXb@example.com`, passwordHash: "x", name: "Other" } });
    const res = await api().post("/api/auth/register").send({ email: `${tag}-a_b@example.com`, password: "password123", name: "Me" });
    expect(res.status).toBe(201);
  });

  it("sets a refresh cookie that lasts 7 days", async () => {
    const res = await api().post("/api/auth/login").send({ email: user.email, password: "password123" });
    expect(String(res.headers["set-cookie"])).toMatch(/refresh_token=[^;]+; Max-Age=604800;/);
  });

  it("changes the password under /api/auth and ends older access tokens", async () => {
    // A token from before the change, as another signed-in device would hold.
    await new Promise((r) => setTimeout(r, 2100));
    const res = await api().post("/api/auth/change-password").set(user.auth).send({ currentPassword: "password123", newPassword: "password456" });
    expect(res.status).toBe(200);
    expect(String(res.headers["set-cookie"])).toContain("refresh_token=");
    expect((await api().get("/api/user/me").set(user.auth)).status).toBe(401);
    expect((await api().get("/api/user/me").set({ Authorization: `Bearer ${res.body.accessToken}` })).status).toBe(200);
  });

  it("limits password guesses per account, whatever the IP", async () => {
    const guess = (i: number) => api().post("/api/auth/login").set("X-Forwarded-For", `9.9.9.${i}`).send({ email: user.email, password: "wrong" });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await guess(i)).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("app", () => {
  it("allows normal use: a signed-in user gets far more than 100 requests, counted per user", async () => {
    const res = await api().get("/api/notifications").set(user.auth);
    expect(res.headers["x-ratelimit-limit"]).toBe("1000");
    expect(res.headers["x-ratelimit-remaining"]).toBe("999");
  });

  it("rate limits the deep health check but not the ones Railway polls", async () => {
    expect((await api().get("/healthz")).headers["x-ratelimit-limit"]).toBeUndefined();
    expect((await api().get("/api/settings/public")).headers["x-ratelimit-limit"]).toBe("1000");
  });

  it("answers unknown origins without CORS headers instead of a 500", async () => {
    const res = await api().get("/api/settings/public").set("Origin", "https://evil.example");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("limits", () => {
  it("never gives someone who pays during the trial less than their plan", () => {
    const trialEndsAt = new Date(Date.now() + 86_400_000);
    expect(getEffectiveLimits({ plan: "PRO", trialEndsAt })).toMatchObject({ maxDocs: 100, maxQuestions: 1000 });
    expect(getEffectiveLimits({ plan: "FREE", trialEndsAt })).toMatchObject({ maxDocs: 50 });
  });

  it("enforces the storage limit", async () => {
    await makeDoc({ sizeBytes: 100 * 1024 * 1024 });
    const res = await upload();
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Storage limit/);
  });
});

describe("documents", () => {
  it("doesn't leave a document processing for ever when the queue is down", async () => {
    m.add.mockRejectedValueOnce(new Error("redis down"));
    const res = await upload();
    expect(res.status).toBe(503);
    expect(await prisma.document.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.usageLog.count({ where: { userId: user.id } })).toBe(0);
  });

  it("refuses an empty file, and private addresses, with a clear message", async () => {
    expect((await upload("")).body.error).toMatch(/empty/);
    const res = await api().post("/api/documents/ingest-url").set(user.auth).send({ url: "http://169.254.169.254/latest/meta-data/" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a public website/);
  });

  it("explains that an imported web page has no file, and reports the type of real files", async () => {
    const web = await makeDoc({ s3Key: "web/u/page.txt" });
    expect((await api().get(`/api/documents/${web.id}/view`).set(user.auth)).status).toBe(404);
    const file = await makeDoc();
    expect((await api().get(`/api/documents/${file.id}/view`).set(user.auth)).body.mimeType).toBe("text/plain");
  });

  it("marks a document with no text as failed, not ready", async () => {
    const doc = await makeDoc({ status: "PROCESSING" });
    await processTextIngestion(user.id, doc.id, "   ");
    const after = await prisma.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(after.status).toBe("FAILED");
    expect(after.errorReason).toMatch(/No readable text/);
  });

  it("doesn't quote passages of a deleted document still in the search index", async () => {
    const doc = await makeDoc();
    const match = (documentId: string, text: string) => ({ id: text, score: 0.9, metadata: { documentId, text, userId: user.id, startIndex: 0 } });
    m.queryVectors.mockResolvedValueOnce([match("00000000-0000-4000-8000-000000000000", "deleted secret"), match(doc.id, "kept")]);
    expect((await retrieveRelevantChunks(user.id, "zzz")).map((c) => c.text)).toEqual(["kept"]);
  });
});

describe("chat", () => {
  const ask = async (content: string) => {
    const session = (await api().post("/api/chat").set(user.auth).send({})).body.session;
    const res = await api().post(`/api/chat/${session.id}/message`).set(user.auth).send({ content });
    return { session, res };
  };

  it("keeps the question exactly as typed", async () => {
    const { session, res } = await ask("Is a < b & c > d?");
    expect(res.status).toBe(200);
    expect(m.buildPrompt.mock.calls[0][2]).toBe("Is a < b & c > d?");
    expect((await prisma.message.findFirstOrThrow({ where: { sessionId: session.id, role: "USER" } })).content).toBe("Is a < b & c > d?");
  });

  it("searches a short follow-up together with the question before it", async () => {
    const doc = await makeDoc();
    await prisma.chunk.createMany({ data: [
      { documentId: doc.id, userId: user.id, text: "The parking fee is 140 dollars.", startIndex: 0 },
      { documentId: doc.id, userId: user.id, text: "Lunch is served at noon.", startIndex: 50 },
    ] });
    const session = (await api().post("/api/chat").set(user.auth).send({ documentIds: [doc.id] })).body.session;
    const send = (content: string) => api().post(`/api/chat/${session.id}/message`).set(user.auth).send({ content });
    await send("Tell me about the parking fee");
    await send("And how much is it?");
    expect(m.buildPrompt.mock.calls[1][3][0].text).toContain("140 dollars");
    expect(m.buildPrompt.mock.calls[1][2]).toBe("And how much is it?");
  });

  it("refuses a blank question", async () => {
    expect((await ask("   ")).res.status).toBe(400);
  });

  it("sends the saved answer's id, which can then be rated", async () => {
    const { session, res } = await ask("hello");
    const id = /"messageId":"([^"]+)"/.exec(res.text)?.[1];
    const rated = await api().post(`/api/chat/${session.id}/messages/${id}/feedback`).set(user.auth).send({ isPositive: true });
    expect(rated.status).toBe(200);
  });

  it("sends only recent history, starting with the user, and moves the chat to the top", async () => {
    const session = (await api().post("/api/chat").set(user.auth).send({})).body.session;
    await prisma.message.createMany({ data: Array.from({ length: 61 }, (_, i) => ({
      sessionId: session.id, role: i % 2 ? "ASSISTANT" as const : "USER" as const, content: `m${i}`, createdAt: new Date(Date.now() - 100_000 + i),
    })) });
    await api().post(`/api/chat/${session.id}/message`).set(user.auth).send({ content: "next" });
    const history = m.buildPrompt.mock.calls[0][1];
    expect(history.length).toBeLessThanOrEqual(20);
    expect(history[0].role).toBe("user");
    expect(history.at(-1).content).toBe("m60");
    const after = await prisma.chatSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(after.updatedAt.getTime()).toBeGreaterThan(new Date(session.updatedAt).getTime());
  });
});
