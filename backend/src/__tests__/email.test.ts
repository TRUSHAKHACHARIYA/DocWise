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
