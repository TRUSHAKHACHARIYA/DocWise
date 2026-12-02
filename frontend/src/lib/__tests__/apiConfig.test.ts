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
