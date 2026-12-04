import { describe, expect, it, vi } from "vitest";
import { processTextIngestion } from "../modules/ingestion/ingestion.service";
import { prisma } from "../utils/prisma";

vi.mock("../utils/prisma", () => ({
  prisma: {
    document: {
      update: vi.fn(),
    },
    chunk: {
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../modules/chunking/chunker.factory", () => ({
  chunkText: vi.fn(() => [{ text: "chunk", startIndex: 0 }]),
}));

vi.mock("../modules/embeddings", () => ({
  embedChunks: vi.fn(async () => {
    throw new Error("embedding failed");
  }),
}));

vi.mock("../services/vectorStore", () => ({
  upsertVectors: vi.fn(),
  deleteVectorsByDocumentId: vi.fn(),
}));

vi.mock("../services/notifications", () => ({ notifyDocumentStatus: vi.fn() }));

vi.mock("../utils/logger", () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

describe("processTextIngestion", () => {
  it("rethrows ingestion errors and leaves the final status to the queue", async () => {
    await expect(processTextIngestion("user-1", "doc-1", "hello world")).rejects.toThrow("embedding failed");

    // The queue (processIngestionData) decides between "retrying" and FAILED,
    // so the service itself must not mark the document FAILED early.
    expect(prisma.document.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });
});
