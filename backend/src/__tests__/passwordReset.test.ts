import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

const sendPasswordResetEmail = vi.fn(async () => ({ messageId: "x" }));
vi.mock("../services/email", () => ({
  sendVerificationEmail: vi.fn(async () => ({ messageId: "x" })),
  sendPasswordResetEmail: (...args: unknown[]) => sendPasswordResetEmail(...(args as [])),
}));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { issuedBeforePasswordChange } from "../utils/auth";

const app = buildApp();
const email = `reset-${Date.now()}@example.com`;

/** A refresh token for the user, issued `secondsAgo` seconds in the past. */
function oldRefreshToken(userId: string, secondsAgo: number) {
  return jwt.sign({ userId, role: "USER", iat: Math.floor(Date.now() / 1000) - secondsAgo }, process.env.JWT_REFRESH_SECRET!, { expiresIn: "7d" });
}

/** Call /auth/refresh with a given refresh token (plus the CSRF pair it needs). */
async function refreshWith(refreshToken: string) {
  const csrf = await request(app.server).get("/api/auth/csrf");
  const csrfCookie = (csrf.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
  return request(app.server)
    .post("/api/auth/refresh")
    .set("Cookie", [...csrfCookie, `refresh_token=${refreshToken}`])
    .set("x-csrf-token", csrf.body.csrfToken)
    .send({});
}

describe("forgot / reset password", () => {
  let userId = "";

  beforeAll(async () => {
    await app.ready();
    const res = await request(app.server).post("/api/auth/register").send({ email, password: "OldPassword1", name: "Reset Test" });
    expect(res.status).toBe(201);
    userId = res.body.user.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
    await prisma.$disconnect();
  });

  it("emails a reset link and answers generically", async () => {
    const res = await request(app.server).post("/api/auth/forgot-password").send({ email });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If an account exists/);
    expect(sendPasswordResetEmail).toHaveBeenCalledWith(email, "Reset Test", expect.any(String));
  });

  it("gives the same answer when the email cannot be sent (no account enumeration)", async () => {
    sendPasswordResetEmail.mockRejectedValueOnce(new Error("Resend API 403"));
    const res = await request(app.server).post("/api/auth/forgot-password").send({ email });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If an account exists/);
    const unknown = await request(app.server).post("/api/auth/forgot-password").send({ email: "nobody-here@example.com" });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(res.body.message);
  });

  it("resets the password with the emailed token, then signs out older sessions", async () => {
    const before = oldRefreshToken(userId, 60);
    expect((await refreshWith(before)).status).toBe(200);

    const { resetPasswordToken } = (await prisma.user.findUnique({ where: { id: userId } }))!;
    expect(resetPasswordToken).toBeTruthy();

    const bad = await request(app.server).post("/api/auth/reset-password").send({ token: "not-a-real-token", password: "NewPassword1" });
    expect(bad.status).toBe(400);

    const ok = await request(app.server).post("/api/auth/reset-password").send({ token: resetPasswordToken, password: "NewPassword1" });
    expect(ok.status).toBe(200);

    // Token is single-use.
    const again = await request(app.server).post("/api/auth/reset-password").send({ token: resetPasswordToken, password: "Another1234" });
    expect(again.status).toBe(400);

    expect((await request(app.server).post("/api/auth/login").send({ email, password: "OldPassword1" })).status).toBe(401);
    expect((await request(app.server).post("/api/auth/login").send({ email, password: "NewPassword1" })).status).toBe(200);

    const stale = await refreshWith(before);
    expect(stale.status).toBe(401);
    expect(stale.body.error).toMatch(/password was changed/);
  });
});

describe("issuedBeforePasswordChange", () => {
  it("rejects tokens from before the change and allows the same second", () => {
    const changed = new Date("2026-12-03T12:00:00.700Z");
    const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
    expect(issuedBeforePasswordChange(at("2026-12-03T11:59:59Z"), changed)).toBe(true);
    expect(issuedBeforePasswordChange(at("2026-12-03T12:00:00Z"), changed)).toBe(false);
    expect(issuedBeforePasswordChange(at("2026-12-03T12:00:05Z"), changed)).toBe(false);
    expect(issuedBeforePasswordChange(at("2026-12-01T00:00:00Z"), null)).toBe(false);
  });
});
