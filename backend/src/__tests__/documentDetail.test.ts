import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { add } = vi.hoisted(() => ({ add: vi.fn(async (..._args: unknown[]) => ({ id: "job" })) }));
vi.mock("../services/queue", () => ({ ingestionQueue: { add } }));
vi.mock("../services/vectorStore", () => ({ deleteVectorsByDocumentId: vi.fn(async () => undefined) }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";

const app = buildApp();
const stamp = Date.now();
let owner: { id: string; token: string };
let other: { id: string; token: string };
let failedFile: string, webPage: string;

async function makeUser(tag: string) {
  const u = await prisma.user.create({ data: { email: `${tag}-${stamp}@example.com`, passwordHash: "x", name: tag, verifiedAt: new Date() } });
  return { id: u.id, token: generateTokens(u.id, u.role).accessToken };
}

beforeAll(async () => {
  await app.ready();
  owner = await makeUser("doc-owner");
  other = await makeUser("doc-other");
  failedFile = (await prisma.document.create({ data: { userId: owner.id, name: "contract.pdf", s3Key: `users/${owner.id}/documents/a.pdf`, sizeBytes: 1000, mimeType: "application/pdf", status: "FAILED", errorReason: "boom", pageCount: 3 } })).id;
  webPage = (await prisma.document.create({ data: { userId: owner.id, name: "Example", s3Key: `web/${owner.id}/1-Example.txt`, sizeBytes: 10, mimeType: "text/plain", status: "FAILED" } })).id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
  await app.close();
  await prisma.$disconnect();
});

const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });

describe("document detail and re-process", () => {
  it("returns full details to the owner only", async () => {
    const res = await request(app.server).get(`/api/documents/${failedFile}`).set(auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.document).toMatchObject({ name: "contract.pdf", pageCount: 3, errorReason: "boom", _count: { chatSessions: 0 } });
    expect((await request(app.server).get(`/api/documents/${failedFile}`).set(auth(other))).status).toBe(404);
  });

  it("re-queues a failed upload from storage and resets its status", async () => {
    const res = await request(app.server).post(`/api/documents/${failedFile}/reprocess`).set(auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.document).toMatchObject({ status: "PROCESSING", errorReason: null, progress: 0 });
    expect(add).toHaveBeenCalledWith("process-file", expect.objectContaining({ documentId: failedFile, s3Key: `users/${owner.id}/documents/a.pdf`, mimetype: "application/pdf" }));
    // Already processing → conflict
    expect((await request(app.server).post(`/api/documents/${failedFile}/reprocess`).set(auth(owner))).status).toBe(409);
  });

  it("explains that web pages must be re-added", async () => {
    const res = await request(app.server).post(`/api/documents/${webPage}/reprocess`).set(auth(owner));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Add the web page again/);
  });

  it("does not let another user re-process", async () => {
    expect((await request(app.server).post(`/api/documents/${webPage}/reprocess`).set(auth(other))).status).toBe(404);
  });
});
