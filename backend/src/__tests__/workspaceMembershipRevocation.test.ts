import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

// Set required environment variables before any imports that depend on them
vi.hoisted(() => {
  process.env.DATABASE_URL ||= "file:./test.db";
  process.env.JWT_ACCESS_SECRET ||= "test-access-secret-minimum-32-chars-long-for-security";
  process.env.JWT_REFRESH_SECRET ||= "test-refresh-secret-minimum-32-chars-long-for-security";
  process.env.S3_ENDPOINT ||= "https://test.s3.amazonaws.com";
  process.env.S3_ACCESS_KEY_ID ||= "test-access-key";
  process.env.S3_SECRET_ACCESS_KEY ||= "test-secret-key";
  process.env.S3_BUCKET_NAME ||= "test-bucket";
  process.env.PINECONE_API_KEY ||= "test-pinecone-key";
  process.env.PINECONE_INDEX ||= "test-index";
});

const { queryVectors, sendWorkspaceInviteEmail } = vi.hoisted(() => ({
  queryVectors: vi.fn(async (..._a: unknown[]) => [] as any[]),
  sendWorkspaceInviteEmail: vi.fn(async (..._a: unknown[]) => ({ messageId: "x" })),
}));
vi.mock("../services/vectorStore", () => ({ queryVectors, upsertVectors: vi.fn(), deleteVectorsByDocumentId: vi.fn() }));
vi.mock("../modules/embeddings", () => ({ embedQuery: vi.fn(async () => [1, 0]), embedChunks: vi.fn(), embeddingProvider: {} }));
vi.mock("../services/email", () => ({ sendWorkspaceInviteEmail, sendNotificationEmail: vi.fn(), sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));
vi.mock("../services/fileStorage", () => ({ getFileUrl: vi.fn(async (k: string) => `https://signed/${k}`), deleteFile: vi.fn(), uploadFile: vi.fn(), getAvatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), downloadFile: vi.fn() }));
vi.mock("../services/queue", () => ({ ingestionQueue: { add: vi.fn() } }));
vi.mock("../services/llm", () => ({
  buildPrompt: vi.fn(async () => ({ systemPrompt: "", messages: [] })),
  // Like the real one: resolves to the whole answer once it has streamed.
  getStreamingLLMResponse: vi.fn(async () => "This document discusses confidential information."),
}));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";

const app = buildApp();
const tag = `revoke-${Date.now()}`;
type U = { id: string; token: string; email: string };
let owner: U, member: U;
let workspaceId = "", folderId = "", documentId = "", sessionId = "", memberId = "";
const as = (u: U) => ({ Authorization: `Bearer ${u.token}` });

async function makeUser(name: string): Promise<U> {
  const email = `${tag}-${name}@example.com`;
  const u = await prisma.user.create({ data: { email, passwordHash: "x", name, verifiedAt: new Date() } });
  return { id: u.id, token: generateTokens(u.id, u.role).accessToken, email };
}

beforeAll(async () => {
  await app.ready();
  [owner, member] = [await makeUser("owner"), await makeUser("member")];
  
  // Create workspace owned by owner
  workspaceId = (await request(app.server).post("/api/workspaces").set(as(owner)).send({ name: "Confidential Workspace" })).body.workspace.id;
  
  // Create folder in workspace
  folderId = (await request(app.server).post("/api/folders").set(as(owner)).send({ name: "Secret Docs", workspaceId })).body.folder.id;
  
  // Create document with sensitive content in the workspace folder
  documentId = (await prisma.document.create({
    data: {
      userId: owner.id,
      folderId,
      name: "confidential.pdf",
      s3Key: `users/${owner.id}/confidential.pdf`,
      sizeBytes: 1000,
      mimeType: "application/pdf",
      status: "READY",
      chunks: {
        create: [
          { userId: owner.id, text: "Secret project code: ALPHA-2024. Budget: $5M.", startIndex: 0, pageNumber: 1 },
          { userId: owner.id, text: "Confidential merger details with Acme Corp.", startIndex: 100, pageNumber: 2 },
        ]
      }
    }
  })).id;
  
  // Invite member to workspace
  const inv = await request(app.server).post(`/api/workspaces/${workspaceId}/members`).set(as(owner)).send({ email: member.email, role: "VIEWER" });
  memberId = inv.body.member.id;
  
  // Member accepts invitation
  await request(app.server).post(`/api/workspaces/invitations/${memberId}/accept`).set(as(member));
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
  await app.close();
  await prisma.$disconnect();
});

describe("Workspace membership revocation security", () => {
  it("member can access document and create chat session before revocation", async () => {
    // Verify member can see the document
    const docResponse = await request(app.server).get(`/api/documents/${documentId}`).set(as(member));
    expect(docResponse.status).toBe(200);
    expect(docResponse.body.document.name).toBe("confidential.pdf");
    
    // Create chat session with the document
    const sessionResponse = await request(app.server).post("/api/chat").set(as(member)).send({ 
      documentIds: [documentId],
      title: "Questions about confidential doc"
    });
    expect(sessionResponse.status).toBe(200);
    sessionId = sessionResponse.body.session.id;
  });

  it("member can send messages and receive document-derived answers before revocation", async () => {
    // Send a message that will retrieve document content
    const messageResponse = await request(app.server)
      .post(`/api/chat/${sessionId}/message`)
      .set(as(member))
      .send({ content: "What is the project code?" });
    
    expect(messageResponse.status).toBe(200);
    
    // Verify the session has messages with sources
    const sessionDetail = await request(app.server).get(`/api/chat/${sessionId}`).set(as(member));
    expect(sessionDetail.status).toBe(200);
    expect(sessionDetail.body.session.messages.length).toBeGreaterThan(0);
    
    // Store message count for later verification
    const messageCount = sessionDetail.body.session.messages.length;
    expect(messageCount).toBeGreaterThanOrEqual(2); // At least user question + assistant answer
  });

  it("revokes workspace membership", async () => {
    // Owner removes member from workspace
    const removeResponse = await request(app.server)
      .delete(`/api/workspaces/${workspaceId}/members/${memberId}`)
      .set(as(owner));
    expect(removeResponse.status).toBe(200);
    
    // Verify membership is deleted
    const memberCheck = await prisma.workspaceMember.findUnique({ where: { id: memberId } });
    expect(memberCheck).toBeNull();
  });

  it("SECURITY: member cannot access document after revocation", async () => {
    // Member should no longer see the document
    const docResponse = await request(app.server).get(`/api/documents/${documentId}`).set(as(member));
    expect(docResponse.status).toBe(404);
    
    // Document should not appear in member's document list
    const docsResponse = await request(app.server).get("/api/documents").set(as(member));
    expect(docsResponse.body.documents.find((d: any) => d.id === documentId)).toBeUndefined();
  });

  it("SECURITY: member cannot send new messages to session with revoked documents", async () => {
    // Attempting to send a new message should be blocked
    const messageResponse = await request(app.server)
      .post(`/api/chat/${sessionId}/message`)
      .set(as(member))
      .send({ content: "What about the budget?" });
    
    expect(messageResponse.status).toBe(403);
    expect(messageResponse.body.error).toMatch(/no longer have access/i);
  });

  it("SECURITY: chat session detail filters out messages with revoked document sources", async () => {
    // Get session detail - should filter messages derived from revoked documents
    const sessionDetail = await request(app.server).get(`/api/chat/${sessionId}`).set(as(member));
    expect(sessionDetail.status).toBe(200);
    
    const session = sessionDetail.body.session;
    
    // Messages with sources from revoked documents should be filtered out
    // If assistant message had sources from the document, it should be removed
    // The user question that prompted it should also be removed
    const assistantMessages = session.messages.filter((m: any) => m.role === "ASSISTANT");
    
    // Verify no assistant messages contain sources from the revoked document
    for (const msg of assistantMessages) {
      if (msg.sources && Array.isArray(msg.sources)) {
        for (const source of msg.sources) {
          expect(source.documentId).not.toBe(documentId);
        }
      }
    }
    
    // Verify the session's documents list doesn't include the revoked document
    expect(session.documents.find((d: any) => d.documentId === documentId)).toBeUndefined();
  });

  it("SECURITY: chat list endpoint filters latest message if it contains revoked document content", async () => {
    // Get chat sessions list
    const listResponse = await request(app.server).get("/api/chat").set(as(member));
    expect(listResponse.status).toBe(200);
    
    const sessions = listResponse.body.sessions;
    const targetSession = sessions.find((s: any) => s.id === sessionId);
    
    // Session should still exist but latest message should be filtered if it had revoked content
    expect(targetSession).toBeDefined();
    
    // If there's a latest message shown, it should not contain sources from revoked documents
    if (targetSession.messages && targetSession.messages.length > 0) {
      const latestMessage = targetSession.messages[0];
      if (latestMessage.sources && Array.isArray(latestMessage.sources)) {
        for (const source of latestMessage.sources) {
          expect(source.documentId).not.toBe(documentId);
        }
      }
    }
  });

  it("SECURITY: member cannot replay cached document content through message history", async () => {
    // Even though the session still exists, the member should not be able to
    // access the historical messages that contained document-derived content
    const sessionDetail = await request(app.server).get(`/api/chat/${sessionId}`).set(as(member));
    expect(sessionDetail.status).toBe(200);
    
    const messages = sessionDetail.body.session.messages;
    
    // Check that no message content contains the sensitive information
    // (This is a heuristic check - in reality, the messages should be filtered)
    const allContent = messages.map((m: any) => m.content).join(" ");
    
    // The filtering should prevent access to document-derived answers
    // We verify this by checking that messages with revoked document sources are removed
    const messagesWithRevokedSources = messages.filter((m: any) => {
      if (!m.sources || !Array.isArray(m.sources)) return false;
      return m.sources.some((s: any) => s.documentId === documentId);
    });
    
    expect(messagesWithRevokedSources.length).toBe(0);
  });

  it("SECURITY: filterAccessibleMessages correctly identifies and removes messages with revoked sources", async () => {
    // Direct test of the filterAccessibleMessages function
    const { filterAccessibleMessages } = await import("../services/workspaceAccess");
    
    // Create test messages with sources
    const testMessages = [
      { id: "1", role: "USER", content: "What is the code?", sources: null },
      { 
        id: "2", 
        role: "ASSISTANT", 
        content: "The code is ALPHA-2024", 
        sources: JSON.stringify([{ documentId, text: "Secret project code: ALPHA-2024", page: 1 }])
      },
      { id: "3", role: "USER", content: "Tell me more", sources: null },
      { 
        id: "4", 
        role: "ASSISTANT", 
        content: "More details...", 
        sources: JSON.stringify([{ documentId, text: "Confidential merger details", page: 2 }])
      },
    ];
    
    // Filter messages for the member (who no longer has access)
    const filtered = await filterAccessibleMessages(member.id, testMessages);
    
    // Both assistant messages should be filtered out because they cite the revoked document
    // Their preceding user messages should also be removed to maintain conversation flow
    expect(filtered.length).toBe(0);
  });

  it("SECURITY: filterAccessibleMessages preserves messages without document sources", async () => {
    const { filterAccessibleMessages } = await import("../services/workspaceAccess");
    
    // Create messages without sources (e.g., general conversation)
    const testMessages = [
      { id: "1", role: "USER", content: "Hello", sources: null },
      { id: "2", role: "ASSISTANT", content: "Hi there!", sources: null },
      { id: "3", role: "USER", content: "How are you?", sources: null },
      { id: "4", role: "ASSISTANT", content: "I'm doing well!", sources: null },
    ];
    
    const filtered = await filterAccessibleMessages(member.id, testMessages);
    
    // All messages should be preserved since they don't cite any documents
    expect(filtered.length).toBe(4);
    expect(filtered).toEqual(testMessages);
  });

  it("SECURITY: filterAccessibleMessages preserves messages citing deleted documents", async () => {
    const { filterAccessibleMessages } = await import("../services/workspaceAccess");
    
    // Create a message citing a non-existent document (simulating a deleted document)
    const deletedDocId = "00000000-0000-0000-0000-000000000000";
    const testMessages = [
      { id: "1", role: "USER", content: "What about X?", sources: null },
      { 
        id: "2", 
        role: "ASSISTANT", 
        content: "X was discussed", 
        sources: JSON.stringify([{ documentId: deletedDocId, text: "Some text", page: 1 }])
      },
    ];
    
    const filtered = await filterAccessibleMessages(member.id, testMessages);
    
    // Messages citing deleted documents should be preserved (not filtered)
    // Only messages citing existing but inaccessible documents should be filtered
    expect(filtered.length).toBe(2);
  });

  it("SECURITY: filterAccessibleMessages handles mixed accessible and revoked documents", async () => {
    const { filterAccessibleMessages } = await import("../services/workspaceAccess");
    
    // Create a document the member still owns
    const memberDoc = await prisma.document.create({
      data: {
        userId: member.id,
        name: "member-doc.txt",
        s3Key: `users/${member.id}/doc.txt`,
        sizeBytes: 100,
        mimeType: "text/plain",
        status: "READY",
      }
    });
    
    const testMessages = [
      { id: "1", role: "USER", content: "Question 1", sources: null },
      { 
        id: "2", 
        role: "ASSISTANT", 
        content: "Answer from member doc", 
        sources: JSON.stringify([{ documentId: memberDoc.id, text: "Member content", page: 1 }])
      },
      { id: "3", role: "USER", content: "Question 2", sources: null },
      { 
        id: "4", 
        role: "ASSISTANT", 
        content: "Answer from revoked doc", 
        sources: JSON.stringify([{ documentId, text: "Revoked content", page: 1 }])
      },
    ];
    
    const filtered = await filterAccessibleMessages(member.id, testMessages);
    
    // First two messages should be preserved (member still has access to memberDoc)
    // Last two should be filtered (documentId is revoked)
    expect(filtered.length).toBe(2);
    expect(filtered[0].id).toBe("1");
    expect(filtered[1].id).toBe("2");
    
    // Cleanup
    await prisma.document.delete({ where: { id: memberDoc.id } });
  });

  it("SECURITY: filterAccessibleMessages removes orphaned user questions", async () => {
    const { filterAccessibleMessages } = await import("../services/workspaceAccess");
    
    // Simulate a conversation where an assistant message is filtered
    // The preceding user question should also be removed
    const testMessages = [
      { id: "1", role: "USER", content: "Safe question", sources: null },
      { id: "2", role: "ASSISTANT", content: "Safe answer", sources: null },
      { id: "3", role: "USER", content: "Question about secret", sources: null },
      { 
        id: "4", 
        role: "ASSISTANT", 
        content: "Secret answer", 
        sources: JSON.stringify([{ documentId, text: "Secret", page: 1 }])
      },
      { id: "5", role: "USER", content: "Another safe question", sources: null },
      { id: "6", role: "ASSISTANT", content: "Another safe answer", sources: null },
    ];
    
    const filtered = await filterAccessibleMessages(member.id, testMessages);
    
    // Messages 3 and 4 should be removed (4 has revoked source, 3 is orphaned user question)
    // Messages 1, 2, 5, 6 should remain
    expect(filtered.length).toBe(4);
    expect(filtered.map((m: any) => m.id)).toEqual(["1", "2", "5", "6"]);
  });

  it("SECURITY: session documents list is filtered to exclude revoked documents", async () => {
    // Get session detail
    const sessionDetail = await request(app.server).get(`/api/chat/${sessionId}`).set(as(member));
    expect(sessionDetail.status).toBe(200);
    
    const session = sessionDetail.body.session;
    
    // The documents array should not include the revoked document
    const documentIds = session.documents.map((d: any) => d.documentId);
    expect(documentIds).not.toContain(documentId);
  });

  it("owner can still access all session data and documents", async () => {
    // Owner should still have full access to the workspace and documents
    const docResponse = await request(app.server).get(`/api/documents/${documentId}`).set(as(owner));
    expect(docResponse.status).toBe(200);
    
    // Owner can create new sessions with the document
    const newSession = await request(app.server).post("/api/chat").set(as(owner)).send({ 
      documentIds: [documentId],
      title: "Owner's session"
    });
    expect(newSession.status).toBe(200);
  });
});
