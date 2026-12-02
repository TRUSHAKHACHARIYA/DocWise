import { afterEach, describe, expect, it, vi } from "vitest";

async function loadWith(url: string | undefined) {
  vi.resetModules();
  if (url === undefined) vi.stubEnv("NEXT_PUBLIC_API_URL", "");
  else vi.stubEnv("NEXT_PUBLIC_API_URL", url);
  return import("../apiConfig");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("apiConfig", () => {
  it("falls back to the local backend when unset", async () => {
    const { API_ORIGIN, API_BASE_URL } = await loadWith(undefined);
    expect(API_ORIGIN).toBe("http://localhost:4000");
    expect(API_BASE_URL).toBe("http://localhost:4000/api");
  });

  it("appends /api to a bare origin", async () => {
    const { API_BASE_URL } = await loadWith("https://api.example.com");
    expect(API_BASE_URL).toBe("https://api.example.com/api");
  });

  it("does not double /api when the URL already ends in /api (the old /api/api 404 bug)", async () => {
    const { API_ORIGIN, API_BASE_URL } = await loadWith("https://api.example.com/api");
    expect(API_ORIGIN).toBe("https://api.example.com");
    expect(API_BASE_URL).toBe("https://api.example.com/api");
  });

  it("tolerates trailing slashes", async () => {
    expect((await loadWith("https://api.example.com/")).API_BASE_URL).toBe("https://api.example.com/api");
    expect((await loadWith("https://api.example.com/api/")).API_BASE_URL).toBe("https://api.example.com/api");
  });
});

describe("auth via proxy (no custom domain)", () => {
  it("sends auth calls straight to the API by default", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com");
    vi.stubEnv("NEXT_PUBLIC_AUTH_VIA_PROXY", "");
    const { AUTH_VIA_PROXY, AUTH_BASE_URL } = await import("../apiConfig");
    expect(AUTH_VIA_PROXY).toBe(false);
    expect(AUTH_BASE_URL).toBe("https://api.example.com/api");
  });

  it("sends auth calls to the app's own origin when enabled", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://docwise.up.railway.app");
    vi.stubEnv("NEXT_PUBLIC_AUTH_VIA_PROXY", "true");
    const { AUTH_BASE_URL, API_BASE_URL } = await import("../apiConfig");
    expect(AUTH_BASE_URL).toBe("/api");
    expect(API_BASE_URL).toBe("https://docwise.up.railway.app/api");
  });
});
