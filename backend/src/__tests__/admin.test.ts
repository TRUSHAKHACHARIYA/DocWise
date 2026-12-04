import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

vi.mock("../services/userCleanup", () => ({ purgeUserFiles: vi.fn(async () => undefined) }));
vi.mock("../services/email", () => ({ sendVerificationEmail: vi.fn(async () => ({})), sendPasswordResetEmail: vi.fn(), sendNotificationEmail: vi.fn() }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";
import { clearSettingsCache } from "../services/systemSettings";

const app = buildApp();
const tag = `adm-${Date.now()}`;
const ids: string[] = [];
let admin = { id: "", token: "" }, alice = { id: "", token: "" };

async function make(name: string, role: "USER" | "ADMIN", extra: object = {}) {
  const u = await prisma.user.create({ data: { email: `${tag}-${name}@example.com`, passwordHash: "x", name, role, ...extra } });
  ids.push(u.id);
  return { id: u.id, token: generateTokens(u.id, u.role).accessToken };
}
const as = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });

beforeAll(async () => {
  await app.ready();
  // Other test files may have left admins behind; this suite counts admins itself.
  await prisma.user.updateMany({ where: { role: "ADMIN", NOT: { email: { startsWith: tag } } }, data: { role: "USER" } });
  admin = await make("admin", "ADMIN", { verifiedAt: new Date() });
  alice = await make("alice", "USER", { plan: "PRO" });
  await make("bob", "USER", { verifiedAt: new Date() });
});
afterEach(async () => {
  await prisma.systemSetting.deleteMany({});
  clearSettingsCache();
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await prisma.$disconnect();
});

describe("admin users", () => {
  it("filters by plan, role and verified status", async () => {
    const pro = await request(app.server).get(`/api/admin/users?search=${tag}&plan=PRO`).set(as(admin));
    expect(pro.body.users.map((u: any) => u.name)).toEqual(["alice"]);
    const unverified = await request(app.server).get(`/api/admin/users?search=${tag}&verified=false`).set(as(admin));
    expect(unverified.body.users.map((u: any) => u.name)).toEqual(["alice"]);
    const admins = await request(app.server).get(`/api/admin/users?search=${tag}&role=ADMIN`).set(as(admin));
    expect(admins.body.total).toBe(1);
    const byName = await request(app.server).get(`/api/admin/users?search=${tag}&sort=name`).set(as(admin));
    expect(byName.body.users.map((u: any) => u.name)).toEqual(["admin", "alice", "bob"]);
  });

  it("updates plan and verification without leaking the password hash", async () => {
    const res = await request(app.server).patch(`/api/admin/users/${alice.id}`).set(as(admin)).send({ plan: "STARTER", verified: true });
    expect(res.status).toBe(200);
    expect(res.body.user.plan).toBe("STARTER");
    expect(res.body.user.verifiedAt).toBeTruthy();
    expect(res.body.user).not.toHaveProperty("passwordHash");
    expect(await prisma.auditLog.count({ where: { actorId: admin.id, action: "ADMIN_USER_UPDATED", targetId: alice.id } })).toBe(1);
  });

  it("protects against admin lock-out", async () => {
    expect((await request(app.server).patch(`/api/admin/users/${admin.id}`).set(as(admin)).send({ role: "USER" })).body.error).toMatch(/your own admin role/);
    expect((await request(app.server).delete(`/api/admin/users/${admin.id}`).set(as(admin))).status).toBe(400);
    // Promote alice, then she cannot demote the admin... but demoting her back works while two admins exist.
    await request(app.server).patch(`/api/admin/users/${alice.id}`).set(as(admin)).send({ role: "ADMIN" }).expect(200);
    await request(app.server).patch(`/api/admin/users/${alice.id}`).set(as(admin)).send({ role: "USER" }).expect(200);
  });

  it("is admin-only", async () => {
    expect((await request(app.server).get("/api/admin/users").set(as(alice))).status).toBe(403);
    expect((await request(app.server).patch("/api/admin/settings").set(as(alice)).send({ maintenanceMode: true })).status).toBe(403);
  });
});

describe("system settings", () => {
  it("closes sign-ups", async () => {
    await request(app.server).patch("/api/admin/settings").set(as(admin)).send({ signupsEnabled: false }).expect(200);
    expect((await request(app.server).get("/api/settings/public")).body.signupsEnabled).toBe(false);
    const res = await request(app.server).post("/api/auth/register").send({ email: `${tag}-new@example.com`, password: "Password123", name: "New" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("SIGNUPS_CLOSED");
  });

  it("maintenance mode blocks users but not admins, login or public settings", async () => {
    await request(app.server).patch("/api/admin/settings").set(as(admin)).send({ maintenanceMode: true, maintenanceMessage: "Back at 5pm" }).expect(200);
    const blocked = await request(app.server).get("/api/user/me").set(as(alice));
    expect(blocked.status).toBe(503);
    expect(blocked.body).toEqual({ error: "Back at 5pm", code: "MAINTENANCE" });
    expect((await request(app.server).get("/api/user/me").set(as(admin))).status).toBe(200);
    expect((await request(app.server).post("/api/auth/login").send({ email: "nobody@example.com", password: "x" })).status).not.toBe(503);
    expect((await request(app.server).get("/api/settings/public")).body).toMatchObject({ maintenanceMode: true, maintenanceMessage: "Back at 5pm" });
    expect((await request(app.server).get("/healthz")).status).toBe(200);

    await request(app.server).patch("/api/admin/settings").set(as(admin)).send({ maintenanceMode: false }).expect(200);
    expect((await request(app.server).get("/api/user/me").set(as(alice))).status).toBe(200);
  });
});
