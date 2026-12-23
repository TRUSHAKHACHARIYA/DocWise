import http from "http";
import { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertPublicUrl, isPublicAddress, scrapeUrl } from "../services/scraper";

let server: http.Server;
let port: number;
let hits = 0;

beforeAll(async () => {
  server = http.createServer((_req, res) => { hits++; res.end("<title>internal</title><body>secret</body>"); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => { server.close(); });

describe("importing a web page can't reach private hosts", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "not-an-ip"])("%s is not public", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])("%s is public", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it("refuses other protocols and disguised IP addresses", () => {
    for (const url of ["file:///etc/passwd", "ftp://example.com", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:7f00:1]/"]) {
      expect(() => assertPublicUrl(url), url).toThrow();
    }
    expect(() => assertPublicUrl("https://example.com/page")).not.toThrow();
  });

  it("refuses a name that resolves to this machine, without connecting", async () => {
    await expect(scrapeUrl(`http://localhost:${port}/`)).rejects.toThrow(/not a public website/);
    await expect(scrapeUrl(`http://127.0.0.1:${port}/`)).rejects.toThrow(/not a public website/);
    expect(hits).toBe(0);
  });
});
