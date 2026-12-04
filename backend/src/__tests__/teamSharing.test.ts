import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { queryVectors, sendWorkspaceInviteEmail } = vi.hoisted(() => ({
  queryVectors: vi.fn(async (..._a: unknown[]) => [] as any[]),
  sendWorkspaceInviteEmail: vi.fn(async (..._a: unknown[]) => ({ messageId: "x" })),
}));
vi.mock("../services/vectorStore", () => ({ queryVectors, upsertVectors: vi.fn(), deleteVectorsByDocumentId: vi.fn() }));
vi.mock("../modules/embeddings", () => ({ embedQuery: vi.fn(async () => [1, 0]), embedChunks: vi.fn(), embeddingProvider: {} }));
vi.mock("../services/email", () => ({ sendWorkspaceInviteEmail, sendNotificationEmail: vi.fn(), sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));
vi.mock("../services/fileStorage", () => ({ getFileUrl: vi.fn(async (k: string) => `https://signed/${k}`), deleteFile: vi.fn(), uploadFile: vi.fn(), getAvatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), downloadFile: vi.fn() }));
vi.mock("../services/queue", () => ({ ingestionQueue: { add: vi.fn() } }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";
import { retrieveRelevantChunks } from "../services/retriever";

const app = buildApp();
const tag = `share-${Date.now()}`;
type U = { id: string; token: string; email: string };
let A: U, B: U, C: U;
let workspaceId = "", folderId = "", sharedDoc = "", bDoc = "", sessionId = "", memberId = "";
const as = (u: U) => ({ Authorization: `Bearer ${u.token}` });

async function make(name: string): Promise<U> {
  const email = `${tag}-${name}@example.com`;
  const u = await prisma.user.create({ data: { email, passwordHash: "x", name, verifiedAt: new Date() } });
  return { id: u.id, token: generateTokens(u.id, u.role).accessToken, email };
}

beforeAll(async () => {
  await app.ready();
  [A, B, C] = [await make("ana"), await make("ben"), await make("cat")];
  workspaceId = (await request(app.server).post("/api/workspaces").set(as(A)).send({ name: "Legal" })).body.workspace.id;
  folderId = (await request(app.server).post("/api/folders").set(as(A)).send({ name: "Contracts", workspaceId })).body.folder.id;
  sharedDoc = (await prisma.document.create({ data: { userId: A.id, folderId, name: "msa.pdf", s3Key: `users/${A.id}/msa.pdf`, sizeBytes: 1, mimeType: "application/pdf", status: "READY",
    chunks: { create: [{ userId: A.id, text: "Termination requires 45 days notice.", startIndex: 0, pageNumber: 2 }] } } })).id;
  bDoc = (await prisma.document.create({ data: { userId: B.id, name: "ben-notes.txt", s3Key: `users/${B.id}/n.txt`, sizeBytes: 1, mimeType: "text/plain", status: "READY" } })).id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
  await app.close();
  await prisma.$disconnect();
});

describe("team sharing", () => {
  it("non-members see nothing", async () => {
    expect((await request(app.server).get(`/api/documents/${sharedDoc}`).set(as(B))).status).toBe(404);
    expect((await request(app.server).get("/api/documents").set(as(B))).body.documents.map((d: any) => d.id)).toEqual([bDoc]);
    expect((await request(app.server).get(`/api/workspaces/${workspaceId}/members`).set(as(B))).status).toBe(404);
  });

  it("owner invites by email; only the invitee can accept", async () => {
    const inv = await request(app.server).post(`/api/workspaces/${workspaceId}/members`).set(as(A)).send({ email: B.email.toUpperCase(), role: "VIEWER" });
    expect(inv.status).toBe(201);
    memberId = inv.body.member.id;
    expect(sendWorkspaceInviteEmail).toHaveBeenCalledWith(B.email, "ana", "Legal", "VIEWER");
    expect(await prisma.notification.count({ where: { userId: B.id, type: "WORKSPACE_INVITE" } })).toBe(1);
    expect((await request(app.server).post(`/api/workspaces/${workspaceId}/members`).set(as(A)).send({ email: B.email })).status).toBe(409);
    expect((await request(app.server).post(`/api/workspaces/${workspaceId}/members`).set(as(B)).send({ email: C.email })).status).toBe(404);

    expect((await request(app.server).post(`/api/workspaces/invitations/${memberId}/accept`).set(as(C))).status).toBe(404);
    const mine = await request(app.server).get("/api/workspaces/invitations").set(as(B));
    expect(mine.body.invitations[0]).toMatchObject({ id: memberId, role: "VIEWER", workspace: { name: "Legal", user: { name: "ana" } } });
    expect((await request(app.server).post(`/api/workspaces/invitations/${memberId}/accept`).set(as(B))).status).toBe(200);
  });

  it("a viewer can read and ask, but not change the owner's document or add folders", async () => {
    const ws = await request(app.server).get("/api/workspaces").set(as(B));
    expect(ws.body.workspaces).toEqual([expect.objectContaining({ id: workspaceId, role: "VIEWER", owner: { id: A.id, name: "ana" }, memberCount: 2 })]);

    const docs = await request(app.server).get("/api/documents").set(as(B));
    expect(docs.body.documents.find((d: any) => d.id === sharedDoc)).toMatchObject({ isOwner: false, ownerName: "ana", folder: { workspace: { id: workspaceId } } });
    expect((await request(app.server).get("/api/documents?scope=own").set(as(B))).body.documents.map((d: any) => d.id)).toEqual([bDoc]);
    expect((await request(app.server).get(`/api/documents/${sharedDoc}`).set(as(B))).status).toBe(200);
    expect((await request(app.server).get(`/api/documents/${sharedDoc}/view`).set(as(B))).body.url).toContain("msa.pdf");
    expect((await request(app.server).get("/api/folders").set(as(B))).body.folders).toEqual([expect.objectContaining({ id: folderId, canAddDocuments: false, isOwner: false })]);

    const session = await request(app.server).post("/api/chat").set(as(B)).send({ documentIds: [sharedDoc] });
    expect(session.status).toBe(200);
    sessionId = session.body.session.id;

    expect((await request(app.server).delete(`/api/documents/${sharedDoc}`).set(as(B))).status).toBe(404);
    expect((await request(app.server).post(`/api/documents/${sharedDoc}/reprocess`).set(as(B))).status).toBe(404);
    expect((await request(app.server).patch(`/api/documents/${sharedDoc}/folder`).set(as(B)).send({ folderId: null })).status).toBe(404);
    expect((await request(app.server).post("/api/folders").set(as(B)).send({ name: "Mine", workspaceId })).status).toBe(404);
    expect((await request(app.server).patch(`/api/documents/${bDoc}/folder`).set(as(B)).send({ folderId })).status).toBe(404);
  });

  it("search looks in the owner's namespace for shared documents", async () => {
    queryVectors.mockClear();
    const chunks = await retrieveRelevantChunks(B.id, "termination notice", 5, [sharedDoc]);
    expect(queryVectors).toHaveBeenCalledWith(A.id, [1, 0], 15, [sharedDoc]);
    expect(chunks.map((c) => c.documentName)).toContain("msa.pdf"); // keyword leg finds A's chunk too
  });

  it("falls back to keyword search when semantic search is down", async () => {
    queryVectors.mockRejectedValueOnce(new Error("pinecone down"));
    const chunks = await retrieveRelevantChunks(B.id, "termination notice", 5, [sharedDoc]);
    expect(chunks.map((c) => c.text)).toContain("Termination requires 45 days notice.");
    // Even a question with no keyword overlap gets passages from the document.
    queryVectors.mockRejectedValueOnce(new Error("pinecone down"));
    const loose = await retrieveRelevantChunks(B.id, "zzz qqq", 5, [sharedDoc]);
    expect(loose.length).toBeGreaterThan(0);
  });

  it("an editor can add folders and their own documents", async () => {
    expect((await request(app.server).patch(`/api/workspaces/${workspaceId}/members/${memberId}`).set(as(B)).send({ role: "EDITOR" })).status).toBe(404);
    await request(app.server).patch(`/api/workspaces/${workspaceId}/members/${memberId}`).set(as(A)).send({ role: "EDITOR" }).expect(200);
    expect((await request(app.server).post("/api/folders").set(as(B)).send({ name: "Ben's", workspaceId })).status).toBe(201);
    expect((await request(app.server).patch(`/api/documents/${bDoc}/folder`).set(as(B)).send({ folderId })).status).toBe(200);
    // Now the owner sees Ben's document as shared.
    expect((await request(app.server).get(`/api/documents/${bDoc}`).set(as(A))).body.document.user.name).toBe("ben");
  });

  it("removing a member cuts off access immediately, including existing chats", async () => {
    await request(app.server).delete(`/api/workspaces/${workspaceId}/members/${memberId}`).set(as(A)).expect(200);
    expect((await request(app.server).get(`/api/documents/${sharedDoc}`).set(as(B))).status).toBe(404);
    const msg = await request(app.server).post(`/api/chat/${sessionId}/message`).set(as(B)).send({ content: "What is the notice period?" });
    expect(msg.status).toBe(403);
    expect(msg.body.error).toMatch(/no longer have access/);
    expect((await request(app.server).get("/api/workspaces").set(as(B))).body.workspaces).toEqual([]);
  });

  it("outsiders can't see members or shared data", async () => {
    expect((await request(app.server).get(`/api/workspaces/${workspaceId}/members`).set(as(C))).status).toBe(404);
    expect((await request(app.server).post("/api/chat/compare").set(as(C)).send({ documentIds: [sharedDoc, bDoc] })).status).toBe(400);
  });
});
