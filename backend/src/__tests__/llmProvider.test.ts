import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A minimal OpenAI-compatible server (the protocol Gemini, Groq, OpenRouter
// and OpenAI all speak), so the real SDK calls are exercised end to end.
let server: http.Server;
let baseURL = "";
const requests: { path: string; body: any; auth?: string }[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      requests.push({ path: req.url!, body, auth: req.headers.authorization });

      if (req.url!.endsWith("/chat/completions") && body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const piece of ["Termination ", "needs 30 days ", "notice [Source 1]."]) {
          res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: body.model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`);
        }
        res.end("data: [DONE]\n\n");
        return;
      }
      if (req.url!.endsWith("/chat/completions")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 0, model: body.model, choices: [{ index: 0, message: { role: "assistant", content: "plain answer" }, finish_reason: "stop" }] }));
        return;
      }
      if (req.url!.endsWith("/embeddings")) {
        const inputs = Array.isArray(body.input) ? body.input : [body.input];
        const dim = body.dimensions ?? 1536;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ object: "list", model: body.model, data: inputs.map((_: string, i: number) => ({ object: "embedding", index: i, embedding: Array(dim).fill(0.01) })) }));
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

async function loadWithEnv(vars: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return {
    llm: await import("../services/llm"),
    embeddings: await import("../modules/embeddings/embedding.factory"),
  };
}

describe("LLM_PROVIDER=openai (OpenAI-compatible hosts)", () => {
  it("streams chat through the configured host, model and key, with the system prompt first", async () => {
    const { llm } = await loadWithEnv({
      LLM_PROVIDER: "openai",
      LLM_BASE_URL: baseURL,
      LLM_API_KEY: "free-key",
      LLM_MODEL: "some-free-model",
    });
    const written: string[] = [];
    const reply = { raw: { write: (s: string) => written.push(s) } } as any;

    const full = await llm.getStreamingLLMResponse(
      "You are DocWise.",
      [{ role: "user", content: "What is the notice period?" }],
      reply
    );

    expect(full).toBe("Termination needs 30 days notice [Source 1].");
    expect(written).toHaveLength(3);
    expect(JSON.parse(written[0].replace(/^data: /, ""))).toEqual({ text: "Termination " });
    const req = requests.filter((r) => r.path.endsWith("/chat/completions")).at(-1)!;
    expect(req.auth).toBe("Bearer free-key");
    expect(req.body.model).toBe("some-free-model");
    expect(req.body.messages[0]).toEqual({ role: "system", content: "You are DocWise." });
    expect(req.body.messages[1]).toEqual({ role: "user", content: "What is the notice period?" });
  });

  it("returns non-streamed answers (used by document compare)", async () => {
    const { llm } = await loadWithEnv({
      LLM_PROVIDER: "openai",
      LLM_BASE_URL: baseURL,
      LLM_API_KEY: "free-key",
      LLM_MODEL: "some-free-model",
    });
    await expect(llm.getSimpleLLMResponse("sys", [{ role: "user", content: "hi" }], 2048)).resolves.toBe("plain answer");
    expect(requests.at(-1)!.body.max_tokens).toBe(2048);
  });

  it("fails clearly when the model is not configured", async () => {
    const { llm } = await loadWithEnv({ LLM_PROVIDER: "openai", LLM_API_KEY: "k", LLM_MODEL: "" });
    await expect(llm.getSimpleLLMResponse("sys", [])).rejects.toThrow(/LLM_MODEL/);
  });
});

describe("OpenAI-compatible embeddings", () => {
  it("uses OPENAI_BASE_URL and requests OPENAI_EMBEDDING_DIMENSIONS", async () => {
    const { embeddings } = await loadWithEnv({
      EMBEDDING_PROVIDER: "openai",
      OPENAI_API_KEY: "embed-key",
      OPENAI_BASE_URL: baseURL,
      OPENAI_EMBEDDING_MODEL: "free-embedding-model",
      OPENAI_EMBEDDING_DIMENSIONS: "768",
    });
    const provider = embeddings.getDefaultEmbeddingProvider();
    expect(provider.getDimensions()).toBe(768);

    const vectors = await provider.embedChunks(["a", "b"]);
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(768);
    const req = requests.at(-1)!;
    expect(req.path).toBe("/v1/embeddings");
    expect(req.auth).toBe("Bearer embed-key");
    expect(req.body).toMatchObject({ model: "free-embedding-model", dimensions: 768, encoding_format: "float" });
  });

  it("keeps the old behaviour when no host or dimensions are set", async () => {
    const { embeddings } = await loadWithEnv({
      EMBEDDING_PROVIDER: "openai",
      OPENAI_API_KEY: "k",
      OPENAI_BASE_URL: "",
      OPENAI_EMBEDDING_MODEL: "text-embedding-3-small",
      OPENAI_EMBEDDING_DIMENSIONS: "",
    });
    expect(embeddings.getDefaultEmbeddingProvider().getDimensions()).toBe(1536);
  });
});
