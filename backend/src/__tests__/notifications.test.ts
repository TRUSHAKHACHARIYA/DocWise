import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { sendNotificationEmail, processTextIngestion } = vi.hoisted(() => ({
  sendNotificationEmail: vi.fn(async (..._a: unknown[]) => ({ messageId: "x" })),
  processTextIngestion: vi.fn(async (..._a: unknown[]) => undefined),
}));
vi.mock("../services/email", () => ({ sendNotificationEmail, sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));
vi.mock("../modules/ingestion/ingestion.service", () => ({ processTextIngestion }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";
import { processIngestionData } from "../services/queue";
import { notifyDocumentStatus } from "../services/notifications";

const app = buildApp();
let userId = "", token = "", docId = "";
const auth = () => ({ Authorization: `Bearer ${token}` });
const job = () => ({ documentId: docId, userId, text: "hello", mimetype: "text/plain", filename: "a.txt", isUrl: true as const });

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `notif-${Date.now()}@example.com`, passwordHash: "x", name: "Nora", verifiedAt: new Date() } });
  userId = u.id; token = generateTokens(u.id, u.role).accessToken;
  docId = (await prisma.document.create({ data: { userId, name: "report.pdf", s3Key: "web/x", sizeBytes: 1, mimeType: "text/plain" } })).id;
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await app.close();
  await prisma.$disconnect();
});

describe("processing status and notifications", () => {
  it("keeps a document PROCESSING with 'Retrying' when attempts remain", async () => {
    processTextIngestion.mockRejectedValueOnce(new Error("Gemini rate limit"));
    await expect(processIngestionData("process-url", job(), 0, 3)).rejects.toThrow();
    const d = await prisma.document.findUnique({ where: { id: docId } });
    expect(d).toMatchObject({ status: "PROCESSING", detailedStatus: "Retrying (attempt 2 of 3)", errorReason: "Gemini rate limit" });
    expect(await prisma.notification.count({ where: { userId } })).toBe(0);
  });

  it("marks FAILED and notifies on the final attempt", async () => {
    processTextIngestion.mockRejectedValueOnce(new Error("Gemini rate limit"));
    await expect(processIngestionData("process-url", job(), 2, 3)).rejects.toThrow();
    expect((await prisma.document.findUnique({ where: { id: docId } }))?.status).toBe("FAILED");
    const n = await prisma.notification.findFirst({ where: { userId } });
    expect(n).toMatchObject({ type: "DOCUMENT_FAILED", title: '"report.pdf" could not be processed', body: "Reason: Gemini rate limit", link: "/documents" });
    expect(sendNotificationEmail).not.toHaveBeenCalled(); // email is opt-in
  });

  it("lists, counts and marks notifications read; emails when opted in", async () => {
    await request(app.server).patch("/api/user/preferences").set(auth()).send({ notifyByEmail: true }).expect(200);
    await notifyDocumentStatus(docId, "READY");
    expect(sendNotificationEmail).toHaveBeenCalledWith(expect.stringContaining("@example.com"), "Nora", '"report.pdf" is ready', "You can now ask questions about it.", "/documents");

    const list = await request(app.server).get("/api/notifications").set(auth());
    expect(list.status).toBe(200);
    expect(list.body.unreadCount).toBe(2);
    expect(list.body.notifications[0].type).toBe("DOCUMENT_READY"); // newest first

    await request(app.server).post("/api/notifications/read").set(auth()).send({ ids: [list.body.notifications[0].id] }).expect(200);
    expect((await request(app.server).get("/api/notifications").set(auth())).body.unreadCount).toBe(1);
    await request(app.server).post("/api/notifications/read").set(auth()).send({}).expect(200);
    expect((await request(app.server).get("/api/notifications").set(auth())).body.unreadCount).toBe(0);
    expect((await request(app.server).get("/api/user/me").set(auth())).body.user.notifyByEmail).toBe(true);
  });
});
