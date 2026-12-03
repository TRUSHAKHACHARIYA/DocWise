import { describe, expect, it, vi } from "vitest";

const describeIndex = vi.fn();
const nsUpsert = vi.fn(async () => undefined);
const nsDeleteOne = vi.fn(async () => undefined);
vi.mock("../services/vectorStore", () => ({
  pc: { describeIndex },
  index: { namespace: () => ({ upsert: nsUpsert, deleteOne: nsDeleteOne }) },
}));
const send = vi.fn(async () => ({}));
vi.mock("../services/fileStorage", () => ({ s3Client: { send } }));
vi.mock("../modules/embeddings", () => ({
  embeddingProvider: { embedQuery: async () => Array(768).fill(0.1), getDimensions: () => 768, getModelName: () => "gemini-embedding-2" },
}));
vi.mock("../services/llm", () => ({ getSimpleLLMResponse: async () => "ok" }));

describe("diagnostics", () => {
  it("passes a correct dense 768-d index and writable bucket", async () => {
    describeIndex.mockResolvedValueOnce({ dimension: 768, metric: "cosine" });
    const { checks } = await import("../services/diagnostics");
    const [vi1, st, em] = await Promise.all([checks.vectorIndex(), checks.storage(), checks.embeddings()]);
    expect(vi1).toMatchObject({ ok: true });
    expect(nsUpsert).toHaveBeenCalledWith({ records: [expect.objectContaining({ values: expect.any(Array) })] });
    expect(st).toMatchObject({ ok: true });
    expect(send).toHaveBeenCalledTimes(2); // put + delete
    expect(em).toMatchObject({ ok: true, detail: "gemini-embedding-2 → 768 dimensions" });
  });

  it("explains an index that uses Pinecone's integrated embedding model", async () => {
    describeIndex.mockResolvedValueOnce({ dimension: 1024, metric: "cosine", embed: { model: "llama-text-embed-v2" } });
    const { checks } = await import("../services/diagnostics");
    const r = await checks.vectorIndex();
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/integrated embedding model; DocWise needs a plain dense vector index/);
  });

  it("explains a dimension mismatch", async () => {
    describeIndex.mockResolvedValueOnce({ dimension: 1536, metric: "cosine" });
    const { checks } = await import("../services/diagnostics");
    expect((await checks.vectorIndex()).error).toMatch(/dimension 1536, but embeddings have 768/);
  });

  it("reports storage errors by name without secrets", async () => {
    send.mockRejectedValueOnce(Object.assign(new Error("The key provided is invalid"), { name: "InvalidAccessKeyId", $metadata: { httpStatusCode: 403 } }));
    const { checks } = await import("../services/diagnostics");
    expect((await checks.storage()).error).toBe("InvalidAccessKeyId (HTTP 403): The key provided is invalid");
  });
});
