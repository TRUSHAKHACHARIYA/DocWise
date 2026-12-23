import crypto from "crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

vi.hoisted(() => {
  process.env.NMI_WEBHOOK_SECRET = "test-nmi-webhook-secret";
  process.env.NMI_PRIVATE_API_KEY = "test-key";
});
const nmi = vi.hoisted(() => ({ post: vi.fn(), delete: vi.fn() }));
vi.mock("../utils/nmi", () => ({ nmi }));
vi.mock("../services/userCleanup", () => ({ purgeUserFiles: vi.fn() }));

import { buildApp } from "../app";
import { prisma } from "../utils/prisma";
import { generateTokens, hashPassword } from "../utils/auth";

const app = buildApp();
const tag = `billing-${Date.now()}`;
let n = 0;
let user: { id: string; auth: { Authorization: string } };

beforeAll(async () => { await app.ready(); });
beforeEach(async () => {
  nmi.post.mockReset();
  nmi.delete.mockReset().mockResolvedValue({});
  const u = await prisma.user.create({ data: { email: `${tag}-${n++}@example.com`, passwordHash: await hashPassword("password123"), name: "Payer", verifiedAt: new Date() } });
  user = { id: u.id, auth: { Authorization: `Bearer ${generateTokens(u.id, u.role).accessToken}` } };
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
  await app.close();
  await prisma.$disconnect();
});

const buy = (planId: string, subId: string) => {
  nmi.post.mockResolvedValueOnce({ data: { id: subId } });
  return request(app.server).post("/api/billing/create-checkout").set(user.auth)
    .send({ planId, paymentToken: "tok", firstName: "A", lastName: "B", email: "a@example.com" });
};
const webhook = (subscription: object, event = "subscription.updated") => {
  const body = JSON.stringify({ event, data: { subscription } });
  const signature = crypto.createHmac("sha256", "test-nmi-webhook-secret").update(body).digest("hex");
  return request(app.server).post("/api/webhooks/nmi").set("Content-Type", "application/json").set("signature", signature).send(body);
};
const plan = async () => (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).plan;

describe("subscriptions", () => {
  it("stops the old subscription when the plan changes, so the customer isn't charged twice", async () => {
    expect((await buy("STARTER", `${tag}-old-${n}`)).status).toBe(200);
    expect((await buy("PRO", `${tag}-new-${n}`)).status).toBe(200);
    expect(nmi.delete).toHaveBeenCalledExactlyOnceWith(`/subscriptions/${tag}-old-${n}`);
    expect(await plan()).toBe("PRO");

    // The old subscription's cancellation then arrives as a webhook.
    const res = await webhook({ id: `${tag}-old-${n}`, customer_id: user.id, status: "cancelled" }, "subscription.cancelled");
    expect(res.body.reason).toBe("not_current_subscription");
    expect(await plan()).toBe("PRO");
  });

  it("refuses to buy the current plan again", async () => {
    await buy("PRO", `${tag}-a-${n}`);
    expect((await buy("PRO", `${tag}-b-${n}`)).status).toBe(409);
    expect(nmi.post).toHaveBeenCalledTimes(1);
  });

  it("charges once when the button is clicked twice", async () => {
    nmi.post.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 100)); return { data: { id: `${tag}-dbl-${n}` } }; });
    const click = () => request(app.server).post("/api/billing/create-checkout").set(user.auth)
      .send({ planId: "PRO", paymentToken: "tok", firstName: "A", lastName: "B", email: "a@example.com" });
    const statuses = (await Promise.all([click(), click()])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(nmi.post).toHaveBeenCalledTimes(1);
  });

  it("keeps the plan when an update doesn't name it, and ends it on cancellation", async () => {
    await buy("PRO", `${tag}-c-${n}`);
    await webhook({ id: `${tag}-c-${n}`, status: "active" });
    expect(await plan()).toBe("PRO");
    await webhook({ id: `${tag}-c-${n}`, status: "cancelled" }, "subscription.cancelled");
    expect(await plan()).toBe("FREE");
  });

  it("stops charging before deleting an account, and keeps the account if that fails", async () => {
    await buy("PRO", `${tag}-d-${n}`);
    const remove = () => request(app.server).delete("/api/user/account").set(user.auth).send({ password: "password123" });

    nmi.delete.mockRejectedValueOnce(new Error("gateway down"));
    expect((await remove()).status).toBe(502);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

    expect((await remove()).status).toBe(200);
    expect(nmi.delete).toHaveBeenLastCalledWith(`/subscriptions/${tag}-d-${n}`);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
  });
});
