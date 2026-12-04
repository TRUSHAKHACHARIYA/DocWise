import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { stored, deleted } = vi.hoisted(() => ({ stored: [] as string[], deleted: [] as string[] }));
vi.mock("../services/fileStorage", () => ({
  uploadAvatar: vi.fn(async (_b: Buffer, mime: string, userId: string) => { const k = `avatars/${userId}/${stored.length}.${mime.split("/")[1]}`; stored.push(k); return k; }),
  getAvatarUrl: vi.fn(async (key: string | null) => (key ? `https://signed.example/${key}` : null)),
  deleteFile: vi.fn(async (key: string) => { deleted.push(key); }),
}));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens } from "../utils/auth";

const app = buildApp();
let userId = "", token = "";
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeAll(async () => {
  await app.ready();
  const u = await prisma.user.create({ data: { email: `avatar-${Date.now()}@example.com`, passwordHash: "x", name: "Ava" } });
  userId = u.id; token = generateTokens(u.id, u.role).accessToken;
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await app.close();
  await prisma.$disconnect();
});

const auth = () => ({ Authorization: `Bearer ${token}` });

describe("profile picture", () => {
  it("uploads, shows in /user/me, replaces and removes", async () => {
    const up = await request(app.server).post("/api/user/avatar").set(auth()).attach("file", png, { filename: "me.png", contentType: "image/png" });
    expect(up.status).toBe(200);
    expect(up.body.avatarUrl).toBe(`https://signed.example/avatars/${userId}/0.png`);

    const me = await request(app.server).get("/api/user/me").set(auth());
    expect(me.body.user.avatarUrl).toBe(up.body.avatarUrl);

    const again = await request(app.server).post("/api/user/avatar").set(auth()).attach("file", png, { filename: "me2.png", contentType: "image/png" });
    expect(again.status).toBe(200);
    expect(deleted).toContain(`avatars/${userId}/0.png`); // old one cleaned up

    const del = await request(app.server).delete("/api/user/avatar").set(auth());
    expect(del.body.avatarUrl).toBeNull();
    expect((await request(app.server).get("/api/user/me").set(auth())).body.user.avatarUrl).toBeNull();
  });

  it("rejects non-images and disguised files", async () => {
    const svg = await request(app.server).post("/api/user/avatar").set(auth()).attach("file", Buffer.from("<svg/>"), { filename: "x.svg", contentType: "image/svg+xml" });
    expect(svg.status).toBe(400);
    const fake = await request(app.server).post("/api/user/avatar").set(auth()).attach("file", Buffer.from("<html>"), { filename: "x.png", contentType: "image/png" });
    expect(fake.status).toBe(400);
    expect(fake.body.error).toMatch(/not a valid image/);
  });

  it("rejects images over 2 MB", async () => {
    const big = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024 + 10)]);
    const res = await request(app.server).post("/api/user/avatar").set(auth()).attach("file", big, { filename: "big.png", contentType: "image/png" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/2 MB/);
  });
});
