import { describe, expect, it } from "vitest";
import { safeRedirect } from "../utils";

describe("safeRedirect", () => {
  it("returns to a page on this site", () => {
    expect(safeRedirect("/workspaces")).toBe("/workspaces");
  });
  it.each([null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)"])("ignores %s", (path) => {
    expect(safeRedirect(path)).toBe("/dashboard");
  });
});
