import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { add, uploadFile } = vi.hoisted(() => ({
  add: vi.fn(async (..._args: unknown[]) => ({ id: "job" })),
  uploadFile: vi.fn(async (..._args: unknown[]): Promise<{ key: string }> => {
    throw new Error("InvalidAccessKeyId");
  }),
}));
vi.mock("../services/queue", () => ({ ingestionQueue: { add } }));
vi.mock("../services/fileStorage", () => ({ uploadFile, getFileUrl: vi.fn(), deleteFile: vi.fn(), getAvatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), downloadFile: vi.fn() }));
vi.mock("../services/vectorStore", () => ({ deleteVectorsByDocumentId: vi.fn(async () => undefined) }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";

const app = buildApp();
let user: { id: string; token: string };

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `nostore-${Date.now()}@example.com`, passwordHash: "x", name: "n", verifiedAt: new Date() } });
  user = { id: u.id, token: generateTokens(u.id, u.role).accessToken };
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: user.id } });
  await app.close();
  await prisma.$disconnect();
});

describe("upload when file storage is down", () => {
  it("still processes the document from the uploaded bytes, but can't open the original", async () => {
    const text = "The notice period is 45 days.";
    const res = await request(app.server)
      .post("/api/documents/upload")
      .set({ Authorization: `Bearer ${user.token}` })
      .attach("file", Buffer.from(text), { filename: "notes.txt", contentType: "text/plain" });
    expect(res.status).toBeLessThan(300);

    const doc = await prisma.document.findFirstOrThrow({ where: { userId: user.id } });
    expect(doc.s3Key.startsWith(`unstored/${user.id}/`)).toBe(true);
    const job = add.mock.calls[0][1] as any;
    expect(job.s3Key).toBeUndefined();
    expect(Buffer.from(job.fileBase64, "base64").toString()).toBe(text);

    const view = await request(app.server).get(`/api/documents/${doc.id}/view`).set({ Authorization: `Bearer ${user.token}` });
    expect(view.status).toBe(404);
    expect(view.body.error).toMatch(/not stored/);
  });
});
