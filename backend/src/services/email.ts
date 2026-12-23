import nodemailer from 'nodemailer';
import { env } from '../config/env';

// How mail is sent, in order of preference:
//   1. SMTP_HOST set        -> that SMTP server.
//   2. BREVO_API_KEY set    -> Brevo's HTTPS API. Works without a domain:
//      EMAIL_FROM only has to be a sender address verified in Brevo.
//   3. RESEND_API_KEY set   -> Resend's HTTPS API. Not Resend's SMTP relay:
//      Railway's trial/hobby plans block outbound SMTP ports, so an SMTP send
//      hangs until it times out and the verification email never arrives.
//      Resend's test sender only delivers to the account owner's address.
//   4. None                 -> Ethereal test inbox (dev only; real users would
//      never get verification links, which locks them out of documents/chat).
type MailOptions = { from: string; to: string; subject: string; html: string };

const SEND_TIMEOUT_MS = 15_000;

const smtpTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.ethereal.email',
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER || 'test@ethereal.email',
    pass: process.env.SMTP_PASS || 'password',
  },
  // Fail fast instead of nodemailer's 2-minute defaults, so a blocked or
  // unreachable server can't stall the request that triggered the email.
  connectionTimeout: SEND_TIMEOUT_MS,
  greetingTimeout: SEND_TIMEOUT_MS,
  socketTimeout: SEND_TIMEOUT_MS,
});

if (env.NODE_ENV === 'production' && !process.env.SMTP_HOST && !env.BREVO_API_KEY && !env.RESEND_API_KEY) {
  console.warn(
    '[email] None of SMTP_HOST, BREVO_API_KEY or RESEND_API_KEY is set — verification and password-reset emails will not be delivered.'
  );
}

async function sendViaResendApi(mail: MailOptions): Promise<{ messageId: string }> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, html: mail.html }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Resend API ${res.status}: ${body?.message || body?.error || res.statusText}`);
  }
  return { messageId: body?.id ?? '' };
}

/** "DocWise <me@x.com>" -> { name: "DocWise", email: "me@x.com" } */
export function parseAddress(from: string): { name?: string; email: string } {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return m[1] ? { name: m[1], email: m[2].trim() } : { email: m[2].trim() };
  return { email: from.trim() };
}

async function sendViaBrevoApi(mail: MailOptions): Promise<{ messageId: string }> {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: parseAddress(mail.from), to: [{ email: mail.to }], subject: mail.subject, htmlContent: mail.html }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Brevo API ${res.status}: ${body?.message || body?.code || res.statusText}`);
  }
  return { messageId: body?.messageId ?? '' };
}

async function deliver(mail: MailOptions, label: string) {
  if (env.NODE_ENV === 'development' && !process.env.SMTP_HOST && !env.BREVO_API_KEY && !env.RESEND_API_KEY) {
    const testAccount = await nodemailer.createTestAccount();
    const devTransporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass },
    });
    const info = await devTransporter.sendMail(mail);
    console.log(`${label} sent (Dev): %s`, nodemailer.getTestMessageUrl(info));
    return info;
  }

  const info = process.env.SMTP_HOST
    ? await smtpTransporter.sendMail(mail)
    : env.BREVO_API_KEY
      ? await sendViaBrevoApi(mail)
      : env.RESEND_API_KEY
        ? await sendViaResendApi(mail)
        : await smtpTransporter.sendMail(mail);
  console.log(`${label} sent: %s`, info.messageId);
  return info;
}

export const sendVerificationEmail = async (email: string, name: string, token: string) => {
  const verificationUrl = `${env.FRONTEND_URL}/verify-email?token=${token}`;

  const mailOptions = {
    from: env.EMAIL_FROM,
    to: email,
    subject: 'Verify your DocWise account',
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #333;">Welcome to DocWise, ${escapeHtml(name)}!</h2>
        <p>Thank you for signing up. Please verify your email address to get started.</p>
        <div style="margin: 30px 0;">
          <a href="${verificationUrl}" 
             style="background-color: #0070f3; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;">
            Verify Email Address
          </a>
        </div>
        <p style="color: #666; font-size: 14px;">
          If the button above doesn't work, copy and paste this link into your browser:
          <br>
          <a href="${verificationUrl}">${verificationUrl}</a>
        </p>
        <hr style="margin: 30px 0; border: 0; border-top: 1px solid #eee;">
        <p style="color: #999; font-size: 12px;">
          If you didn't create an account, you can safely ignore this email.
        </p>
      </div>
    `,
  };

  try {
    return await deliver(mailOptions, 'Verification email');
  } catch (error) {
    console.error('Error sending verification email:', error);
    throw error;
  }
};

export const sendPasswordResetEmail = async (email: string, name: string, token: string) => {
  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${token}`;

  const mailOptions = {
    from: env.EMAIL_FROM,
    to: email,
    subject: 'Reset your DocWise password',
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #333;">Password Reset Request</h2>
        <p>Hi ${escapeHtml(name)},</p>
        <p>We received a request to reset your DocWise password. Click the button below to set a new password. This link will expire in 1 hour.</p>
        <div style="margin: 30px 0;">
          <a href="${resetUrl}" 
             style="background-color: #0070f3; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;">
            Reset Password
          </a>
        </div>
        <p style="color: #666; font-size: 14px;">
          If you didn't request a password reset, you can safely ignore this email.
        </p>
        <hr style="margin: 30px 0; border: 0; border-top: 1px solid #eee;">
        <p style="color: #999; font-size: 12px;">
          DocWise Security Team
        </p>
      </div>
    `,
  };

  try {
    return await deliver(mailOptions, 'Password reset email');
  } catch (error) {
    console.error('Error sending password reset email:', error);
    throw error;
  }
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Copy of an in-app notification, for users who turned on email notifications. */
export const sendNotificationEmail = async (email: string, name: string, title: string, body: string | null, link: string | null) => {
  const url = link ? `${env.FRONTEND_URL}${link}` : env.FRONTEND_URL;
  return deliver({
    from: env.EMAIL_FROM,
    to: email,
    subject: `DocWise: ${title}`,
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <p>Hi ${escapeHtml(name)},</p>
        <h2 style="color: #333; font-size: 18px;">${escapeHtml(title)}</h2>
        ${body ? `<p style="color: #555;">${escapeHtml(body)}</p>` : ''}
        <p><a href="${escapeHtml(url)}" style="color: #c25b3a; font-weight: bold;">Open DocWise</a></p>
        <p style="color: #999; font-size: 12px;">You get these emails because email notifications are on in Settings.</p>
      </div>`,
  }, 'Notification email');
};

/** Invitation to a shared workspace (the invitee may not have an account yet). */
export const sendWorkspaceInviteEmail = async (email: string, inviterName: string, workspaceName: string, role: string) => {
  const url = `${env.FRONTEND_URL}/workspaces`;
  return deliver({
    from: env.EMAIL_FROM,
    to: email,
    subject: `${inviterName} invited you to "${workspaceName}" on DocWise`,
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #333; font-size: 18px;">You're invited to a DocWise workspace</h2>
        <p>${escapeHtml(inviterName)} invited you to <strong>${escapeHtml(workspaceName)}</strong> as ${role === 'EDITOR' ? 'an editor' : 'a viewer'}.</p>
        <p>Sign in (or create an account with this email address), then accept the invitation on the Workspaces page.</p>
        <p><a href="${escapeHtml(url)}" style="color: #c25b3a; font-weight: bold;">Open DocWise</a></p>
      </div>`,
  }, 'Workspace invite email');
};
