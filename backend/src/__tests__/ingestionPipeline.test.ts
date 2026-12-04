import { beforeEach, describe, expect, it, vi } from "vitest";

const downloadFile = vi.fn(async (_key: string) => Buffer.from("%PDF-1.4 stored bytes"));
vi.mock("../services/fileStorage", () => ({ downloadFile }));

const upsert = vi.fn(async (_opts: unknown) => undefined);
vi.mock("@pinecone-database/pinecone", () => ({
  Pinecone: class {
    index() {
      return { namespace: () => ({ upsert, query: vi.fn(), deleteMany: vi.fn() }) };
    }
  },
}));

beforeEach(() => {
  downloadFile.mockClear();
  upsert.mockClear();
});

describe("ingestion job file bytes", () => {
  it("restores the file from a job that went through BullMQ's JSON serialisation", async () => {
    const { loadFileBytes } = await import("../services/queue");
    const original = Buffer.from("%PDF-1.4 real bytes");
    // What the worker actually receives from Redis:
    const fromRedis = JSON.parse(JSON.stringify({ documentId: "d", userId: "u", buffer: original, mimetype: "application/pdf", filename: "a.pdf" }));
    expect(Buffer.isBuffer(fromRedis.buffer)).toBe(false);

    const bytes = await loadFileBytes(fromRedis);
    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(bytes.equals(original)).toBe(true);
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("downloads the file from storage when the job only carries its key", async () => {
    const { loadFileBytes } = await import("../services/queue");
    const bytes = await loadFileBytes({ documentId: "d", userId: "u", s3Key: "users/u/documents/x.pdf", mimetype: "application/pdf", filename: "a.pdf" });
    expect(downloadFile).toHaveBeenCalledWith("users/u/documents/x.pdf");
    expect(bytes.toString()).toBe("%PDF-1.4 stored bytes");
  });

  it("uses base64 bytes carried in the job when storage was unavailable at upload", async () => {
    const { loadFileBytes } = await import("../services/queue");
    const original = Buffer.from("%PDF-1.4 unstored bytes");
    const bytes = await loadFileBytes({ documentId: "d", userId: "u", fileBase64: original.toString("base64"), mimetype: "application/pdf", filename: "a.pdf" });
    expect(bytes.equals(original)).toBe(true);
    expect(downloadFile).not.toHaveBeenCalled();
  });
});

describe("vector store", () => {
  it("upserts with the Pinecone v7 { records } shape, in batches of 100", async () => {
    const { upsertVectors } = await import("../services/vectorStore");
    const vectors = Array.from({ length: 150 }, (_, i) => ({ id: `v${i}`, values: [1, 0], metadata: { documentId: "d", userId: "u", text: "t", startIndex: 0 } }));
    await upsertVectors("u", vectors);
    expect(upsert).toHaveBeenCalledTimes(2);
    const first = upsert.mock.calls[0][0] as { records: unknown[] };
    expect(Array.isArray(first)).toBe(false);
    expect(first.records).toHaveLength(100);
  });
});
