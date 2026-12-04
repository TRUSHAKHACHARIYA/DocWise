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
  it("still makes the document READY (keyword search only) when embedding fails", async () => {
    await processTextIngestion("user-1", "doc-1", "hello world");

    expect(prisma.chunk.createMany).toHaveBeenCalled();
    expect(prisma.document.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "READY", detailedStatus: "Complete (keyword search only)" }) }),
    );
    expect(prisma.document.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });
});
