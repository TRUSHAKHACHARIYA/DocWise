import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A fake S3-compatible server that records upload request headers.
let server: http.Server;
let endpoint = "";
const seen: { method: string; url: string; headers: http.IncomingHttpHeaders }[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers });
      res.writeHead(200, { ETag: '"abc"' }).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

async function load(endpointUrl: string) {
  vi.resetModules();
  vi.stubEnv("S3_ENDPOINT", endpointUrl);
  vi.stubEnv("S3_REGION", "us-east-005");
  vi.stubEnv("S3_BUCKET_NAME", "docwise-files");
  vi.stubEnv("S3_ACCESS_KEY_ID", "key");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  return import("../services/fileStorage");
}

describe("file storage on S3-compatible hosts (Backblaze B2, R2, MinIO)", () => {
  it("uploads without the default CRC32 checksum headers B2 rejects, path-style", async () => {
    const { uploadFile } = await load(endpoint);
    const { key } = await uploadFile(Buffer.from("%PDF-1.4 test"), "application/pdf", "a.pdf", "user1");

    expect(key).toMatch(/^users\/user1\/documents\/[0-9a-f]{32}\.pdf$/);
    const put = seen.find((r) => r.method === "PUT")!;
    expect(put.url.startsWith("/docwise-files/users/user1/documents/")).toBe(true);
    const checksumHeaders = Object.keys(put.headers).filter((h) => h.startsWith("x-amz-checksum") || h === "x-amz-sdk-checksum-algorithm");
    expect(checksumHeaders).toEqual([]);
  });

  it("keeps the SDK's default checksums for real AWS S3", async () => {
    const { s3Client } = await load("https://s3.us-east-1.amazonaws.com");
    expect(await s3Client.config.requestChecksumCalculation()).toBe("WHEN_SUPPORTED");
  });
});
