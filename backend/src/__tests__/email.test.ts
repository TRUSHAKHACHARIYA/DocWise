import { afterEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn(async () => ({ messageId: "smtp-id" }));
vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({ sendMail })),
    createTestAccount: vi.fn(),
    getTestMessageUrl: vi.fn(),
  },
}));

async function loadEmail(vars: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return import("../services/email");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  sendMail.mockClear();
});

describe("email delivery", () => {
  it("sends through Resend's HTTPS API (not SMTP) when RESEND_API_KEY is set", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "re_123" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendVerificationEmail } = await loadEmail({
      NODE_ENV: "production",
      RESEND_API_KEY: "re_test_key",
      SMTP_HOST: "",
      EMAIL_FROM: "DocWise <onboarding@resend.dev>",
      FRONTEND_URL: "https://doc-wise-iota.vercel.app",
    });

    const info = await sendVerificationEmail("user@example.com", "Ada", "tok123");

    expect(info.messageId).toBe("re_123");
    expect(sendMail).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ from: "DocWise <onboarding@resend.dev>", to: ["user@example.com"], subject: "Verify your DocWise account" });
    expect(body.html).toContain("https://doc-wise-iota.vercel.app/verify-email?token=tok123");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends through Brevo's HTTPS API when BREVO_API_KEY is set (no domain needed)", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ messageId: "<br-1@smtp-relay>" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendVerificationEmail } = await loadEmail({
      NODE_ENV: "production",
      BREVO_API_KEY: "xkeysib-test",
      RESEND_API_KEY: "re_test_key",
      SMTP_HOST: "",
      EMAIL_FROM: "DocWise <someone@gmail.com>",
      FRONTEND_URL: "https://doc-wise-iota.vercel.app",
    });

    const info = await sendVerificationEmail("user@example.com", "Ada", "tok123");

    expect(info.messageId).toBe("<br-1@smtp-relay>");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-test");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ sender: { name: "DocWise", email: "someone@gmail.com" }, to: [{ email: "user@example.com" }], subject: "Verify your DocWise account" });
    expect(body.htmlContent).toContain("/verify-email?token=tok123");
  });

  it("reports Brevo's error instead of claiming success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "unauthorized", message: "Sender not valid" }), { status: 400 })));
    const { sendPasswordResetEmail } = await loadEmail({ NODE_ENV: "production", BREVO_API_KEY: "k", SMTP_HOST: "" });
    await expect(sendPasswordResetEmail("a@b.com", "Bo", "t")).rejects.toThrow(/Brevo API 400: Sender not valid/);
  });

  it("parses sender addresses", async () => {
    const { parseAddress } = await loadEmail({});
    expect(parseAddress("DocWise <me@x.com>")).toEqual({ name: "DocWise", email: "me@x.com" });
    expect(parseAddress('"Doc Wise" <me@x.com>')).toEqual({ name: "Doc Wise", email: "me@x.com" });
    expect(parseAddress("me@x.com")).toEqual({ email: "me@x.com" });
  });

  it("reports Resend's error instead of claiming success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "You can only send testing emails to your own email address" }), { status: 403 })));
    const { sendPasswordResetEmail } = await loadEmail({ NODE_ENV: "production", RESEND_API_KEY: "re_test_key", SMTP_HOST: "" });

    await expect(sendPasswordResetEmail("someone@else.com", "Bo", "t")).rejects.toThrow(/Resend API 403: You can only send testing emails/);
  });

  it("uses SMTP when SMTP_HOST is configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { sendVerificationEmail } = await loadEmail({ NODE_ENV: "production", RESEND_API_KEY: "re_test_key", SMTP_HOST: "smtp.example.com" });

    await sendVerificationEmail("user@example.com", "Ada", "tok");
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
