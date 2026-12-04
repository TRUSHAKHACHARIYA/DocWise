import IORedis from 'ioredis';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { prisma } from '../utils/prisma';
import { s3Client } from './fileStorage';
import { pc, index } from './vectorStore';
import { embeddingProvider } from '../modules/embeddings';
import { getSimpleLLMResponse } from './llm';

/**
 * Deep readiness checks for every external service DocWise depends on.
 * Each check exercises the real code path (write a file, write a vector,
 * embed a string, ...) so misconfiguration shows up here with the provider's
 * own error message instead of as a generic "upload failed" for users.
 * Results never include keys or connection strings.
 */
export interface CheckResult {
  ok: boolean;
  ms: number;
  detail?: string;
  error?: string;
}

const TIMEOUT_MS = 10_000;

function describeError(err: unknown): string {
  const e = err as { name?: string; message?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  const status = e?.$metadata?.httpStatusCode ? ` (HTTP ${e.$metadata.httpStatusCode})` : '';
  const name = e?.Code || e?.name || 'Error';
  const message = (e?.message || String(err)).replace(/\s+/g, ' ').slice(0, 300);
  return `${name}${status}: ${message}`;
}

async function run(fn: () => Promise<string | void>): Promise<CheckResult> {
  const t0 = Date.now();
  try {
    const detail = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS)),
    ]);
    return { ok: true, ms: Date.now() - t0, ...(detail ? { detail } : {}) };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, error: describeError(err) };
  }
}

export const checks = {
  database: () => run(async () => {
    await prisma.$queryRaw`SELECT 1`;
  }),

  redis: () => run(async () => {
    const client = new IORedis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 5_000 });
    try {
      await client.connect();
      await client.ping();
    } finally {
      client.disconnect();
    }
  }),

  // Write and delete a tiny object: the same PutObject path uploads use.
  storage: () => run(async () => {
    const key = `diagnostics/healthcheck-${Date.now()}.txt`;
    await s3Client.send(new PutObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key, Body: 'ok', ContentType: 'text/plain' }));
    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key }));
    return `bucket "${env.S3_BUCKET_NAME}" writable`;
  }),

  embeddings: () => run(async () => {
    const vector = await embeddingProvider.embedQuery('DocWise diagnostics');
    const expected = embeddingProvider.getDimensions();
    if (vector.length !== expected) {
      throw new Error(`model returned ${vector.length} dimensions, but the app is configured for ${expected}`);
    }
    return `${embeddingProvider.getModelName()} → ${vector.length} dimensions`;
  }),

  // Describe the index, then write and delete one vector in a private
  // namespace: the same upsert path ingestion uses.
  vectorIndex: () => run(async () => {
    const model = await pc.describeIndex(env.PINECONE_INDEX);
    const expected = embeddingProvider.getDimensions();
    if (model.embed) {
      throw new Error(`index "${env.PINECONE_INDEX}" uses Pinecone's integrated embedding model; DocWise needs a plain dense vector index (bring your own vectors)`);
    }
    if (model.dimension && model.dimension !== expected) {
      throw new Error(`index "${env.PINECONE_INDEX}" has dimension ${model.dimension}, but embeddings have ${expected}`);
    }
    const ns = index.namespace('__diagnostics__');
    const id = `healthcheck-${Date.now()}`;
    const values = Array.from({ length: expected }, (_, i) => (i === 0 ? 1 : 0));
    await ns.upsert({ records: [{ id, values, metadata: { documentId: 'diagnostics', userId: 'diagnostics', text: 'ok', startIndex: 0 } }] });
    await ns.deleteOne({ id });
    return `index "${env.PINECONE_INDEX}" (${model.dimension} dims, ${model.metric}) writable`;
  }),

  llm: () => run(async () => {
    const answer = await getSimpleLLMResponse('Reply with the single word: ok', [{ role: 'user', content: 'ping' }], 5);
    const model = env.LLM_PROVIDER === 'openai' ? env.LLM_MODEL : env.ANTHROPIC_MODEL;
    return `${env.LLM_PROVIDER}/${model} replied "${answer.trim().slice(0, 20)}"`;
  }),

  email: async (): Promise<CheckResult> => {
    if (process.env.SMTP_HOST) return { ok: true, ms: 0, detail: 'SMTP' };
    if (env.BREVO_API_KEY) return { ok: true, ms: 0, detail: `Brevo API, from "${env.EMAIL_FROM}"` };
    if (env.RESEND_API_KEY) {
      // Resend's shared test sender only delivers to the Resend account owner,
      // so every other new user would never get their verification email.
      if (/@resend\.dev>?\s*$/i.test(env.EMAIL_FROM)) {
        return { ok: false, ms: 0, error: `Resend's test sender (${env.EMAIL_FROM}) only delivers to your own Resend address; other users can't verify. Set BREVO_API_KEY or verify a domain in Resend.` };
      }
      return { ok: true, ms: 0, detail: `Resend API, from "${env.EMAIL_FROM}"` };
    }
    return { ok: false, ms: 0, error: 'None of SMTP_HOST, BREVO_API_KEY or RESEND_API_KEY is set; verification emails cannot be sent' };
  },
};

export async function runDiagnostics(opts: { includeLlm?: boolean } = {}) {
  const names = (Object.keys(checks) as (keyof typeof checks)[]).filter((n) => n !== 'llm' || opts.includeLlm);
  const results = await Promise.all(names.map(async (n) => [n, await checks[n]()] as const));
  const out = Object.fromEntries(results) as Record<string, CheckResult>;
  return { ok: Object.values(out).every((r) => r.ok), checks: out };
}
