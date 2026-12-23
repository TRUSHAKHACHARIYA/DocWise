import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { hashPassword, comparePassword, generateTokens, verifyRefreshToken, issuedBeforePasswordChange, setRefreshCookie } from '../utils/auth';
import { v4 as uuidv4 } from 'uuid';
import { sendVerificationEmail, sendPasswordResetEmail } from '../services/email';
import { requireAuth } from '../middleware/auth';
import { changePassword } from './user';
import { getAvatarUrl } from '../services/fileStorage';
import { getSettings } from '../services/systemSettings';
import { logAudit } from '../services/audit';
import { getTrialEndDate } from '../services/usage';

const emailField = z.string().trim().toLowerCase().email();

/**
 * Emails are stored in lower case, but accounts created before that may have
 * capitals in them, so fall back to a case-insensitive match.
 */
async function findUserByEmail(email: string) {
  const exact = await prisma.user.findUnique({ where: { email } });
  if (exact) return exact;
  // Compared again here because the database treats "_" and "%" as wildcards.
  const candidates = await prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' } } });
  return candidates.find((u) => u.email.toLowerCase() === email) ?? null;
}

/** Limits per IP for routes that send email or create accounts. */
const emailRateLimit = { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } };

const registerSchema = z.object({
  email: emailField,
  password: z.string().min(8),
  name: z.string().min(2),
});

const loginSchema = z.object({
  email: emailField,
  password: z.string(),
});

const verifyEmailSchema = z.object({
  token: z.string(),
});

const resendVerificationSchema = z.object({
  email: emailField,
});

const forgotPasswordSchema = z.object({
  email: emailField,
});

const resetPasswordSchema = z.object({
  token: z.string(),
  password: z.string().min(8),
});

export async function authRoutes(app: FastifyInstance) {
  // Public: mints a CSRF token (and its backing secret cookie) for a browser
  // that doesn't have one yet. The SPA calls this once on boot, before it has
  // any session, so it can attach a valid x-csrf-token to the silent
  // /auth/refresh call that resumes a session from the httpOnly cookie.
  app.get('/csrf', async (_req, reply) => {
    return reply.send({ csrfToken: reply.generateCsrf() });
  });

  app.post('/register', emailRateLimit, async (req, reply) => {
    try {
      if (!(await getSettings()).signupsEnabled) {
        return reply.code(403).send({ error: 'Sign-ups are currently closed.', code: 'SIGNUPS_CLOSED' });
      }
      const { email, password, name } = registerSchema.parse(req.body);

      const existingUser = await findUserByEmail(email);
      if (existingUser) {
        return reply.code(400).send({ error: 'Email already registered' });
      }

      const passwordHash = await hashPassword(password);
      
      const verificationToken = uuidv4();
      const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          name,
          verificationToken,
          verificationExpires,
        },
      });

      // Send verification email
      try {
        await sendVerificationEmail(email, name, verificationToken);
      } catch (emailError) {
        app.log.error({ err: emailError }, 'Failed to send verification email');
      }

      await logAudit(user.id, 'USER_REGISTERED', 'User', user.id);
      
      return reply.code(201).send({
        message: 'Registration successful. Please check your email to verify your account.',
        user: { id: user.id, email: user.email, name: user.name },
      });
    } catch (error: any) {
      // Two sign-ups with the same address at the same moment.
      if (error?.code === 'P2002') return reply.code(400).send({ error: 'Email already registered' });
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ error: 'Validation failed', details: error.flatten().fieldErrors });
      }
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });

  app.post('/login', {
    config: {
      rateLimit: {
        max: 10,
        timeWindow: '15 minutes',
        // Per account. preHandler, because the body isn't parsed any earlier.
        hook: 'preHandler' as const,
        keyGenerator: (req: any) =>
          typeof req.body?.email === 'string' ? `login:${req.body.email.trim().toLowerCase()}` : req.ip
      }
    }
  }, async (req, reply) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      
      const user = await findUserByEmail(email);
      if (!user) {
        return reply.code(401).send({ error: 'Invalid credentials' });
      }

      const isValid = await comparePassword(password, user.passwordHash);
      if (!isValid) {
        return reply.code(401).send({ error: 'Invalid credentials' });
      }

      const tokens = generateTokens(user.id, user.role);

      setRefreshCookie(reply, tokens.refreshToken);
      await logAudit(user.id, 'USER_LOGIN', 'User', user.id, undefined, req.ip, req.headers['user-agent']);

      return reply.send({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          plan: user.plan,
          role: user.role,
          verified: !!user.verifiedAt,
          verifiedAt: user.verifiedAt,
          avatarUrl: await getAvatarUrl(user.avatarKey),
        },
        accessToken: tokens.accessToken,
        csrfToken: reply.generateCsrf(),
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ error: 'Validation failed', details: error.flatten().fieldErrors });
      }
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });

  // The refresh token cookie is httpOnly and sent automatically by the browser,
  // so this is the one mutating endpoint authenticated purely by a cookie —
  // require a matching CSRF token (issued alongside the access token at
  // login/verify/refresh) so a cross-site request can't trigger a token
  // rotation on a logged-in user's behalf.
  app.post('/refresh', { preHandler: app.csrfProtection }, async (req, reply) => {
    try {
      const refreshToken = req.cookies.refresh_token;
      
      if (!refreshToken) {
        return reply.code(401).send({ error: 'Refresh token missing' });
      }
      
      const decoded = verifyRefreshToken(refreshToken);
      const user = await prisma.user.findUnique({ where: { id: decoded.userId } });

      if (!user) {
        return reply.code(401).send({ error: 'Invalid token' });
      }

      if (issuedBeforePasswordChange(decoded.iat, user.passwordChangedAt)) {
        return reply.code(401).send({ error: 'Session ended because the password was changed. Please sign in again.' });
      }

      const tokens = generateTokens(user.id, user.role);

      setRefreshCookie(reply, tokens.refreshToken);

      return reply.send({ accessToken: tokens.accessToken, csrfToken: reply.generateCsrf() });
    } catch (error) {
      return reply.code(401).send({ error: 'Invalid or expired refresh token' });
    }
  });

  app.post('/verify-email', async (req, reply) => {
    try {
      const { token } = verifyEmailSchema.parse(req.body);

      const user = await prisma.user.findFirst({
        where: {
          verificationToken: token,
          verificationExpires: { gt: new Date() },
        },
      });

      if (!user) {
        return reply.code(400).send({ error: 'Invalid or expired verification token' });
      }

      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: {
          verifiedAt: new Date(),
          verificationToken: null,
          verificationExpires: null,
          trialEndsAt: getTrialEndDate(), // Activate 7-day trial
        },
      });

      await logAudit(user.id, 'USER_EMAIL_VERIFIED', 'User', user.id);

      const tokens = generateTokens(user.id, user.role);

      setRefreshCookie(reply, tokens.refreshToken);

      return reply.send({
        message: 'Email verified successfully',
        user: { id: user.id, email: user.email, name: user.name, plan: user.plan, role: user.role, verifiedAt: updatedUser.verifiedAt, avatarUrl: await getAvatarUrl(user.avatarKey) },
        accessToken: tokens.accessToken,
        csrfToken: reply.generateCsrf(),
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ error: 'Validation failed', details: error.flatten().fieldErrors });
      }
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });

  app.post('/resend-verification', emailRateLimit, async (req, reply) => {
    try {
      const { email } = resendVerificationSchema.parse(req.body);

      const user = await findUserByEmail(email);
      if (!user) {
        // Return 200 even if user doesn't exist for security
        return reply.send({ message: 'If an account exists, a verification email has been sent.' });
      }

      if (user.verifiedAt) {
        return reply.code(400).send({ error: 'Email is already verified' });
      }

      const verificationToken = uuidv4();
      const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await prisma.user.update({
        where: { id: user.id },
        data: {
          verificationToken,
          verificationExpires,
        },
      });

      await sendVerificationEmail(user.email, user.name, verificationToken);

      return reply.send({ message: 'Verification email resent successfully' });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ error: 'Validation failed' });
      }
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });

  // Lives here rather than under /user because it sets the refresh cookie:
  // when auth is proxied through the frontend's domain, only /api/auth/* is.
  app.post('/change-password', { preHandler: requireAuth, ...emailRateLimit }, changePassword);

  app.post('/logout', async (req, reply) => {
    reply.clearCookie('refresh_token', { path: '/api/auth/refresh' });
    return reply.send({ message: 'Logged out successfully' });
  });

  app.post('/forgot-password', emailRateLimit, async (req, reply) => {
    try {
      const { email } = forgotPasswordSchema.parse(req.body);

      const user = await findUserByEmail(email);
      if (!user) {
        // Security: Don't reveal if user exists
        return reply.send({ message: 'If an account exists with that email, a reset link has been sent.' });
      }

      const resetPasswordToken = uuidv4();
      const resetPasswordExpires = new Date(Date.now() + 1 * 60 * 60 * 1000); // 1 hour

      await prisma.user.update({
        where: { id: user.id },
        data: { resetPasswordToken, resetPasswordExpires },
      });

      // Answer the same way whether or not the email could be sent, so the
      // response never reveals which addresses have accounts.
      try {
        await sendPasswordResetEmail(user.email, user.name, resetPasswordToken);
      } catch (emailError) {
        app.log.error({ err: emailError }, 'Failed to send password reset email');
      }
      await logAudit(user.id, 'PASSWORD_RESET_REQUESTED', 'User', user.id);

      return reply.send({ message: 'If an account exists with that email, a reset link has been sent.' });
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Invalid email' });
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });

  app.post('/reset-password', async (req, reply) => {
    try {
      const { token, password } = resetPasswordSchema.parse(req.body);

      const user = await prisma.user.findFirst({
        where: {
          resetPasswordToken: token,
          resetPasswordExpires: { gt: new Date() },
        },
      });

      if (!user) {
        return reply.code(400).send({ error: 'Invalid or expired reset token' });
      }

      const passwordHash = await hashPassword(password);

      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetPasswordToken: null,
          resetPasswordExpires: null,
          passwordChangedAt: new Date(),
        },
      });

      await logAudit(user.id, 'PASSWORD_RESET_SUCCESSFUL', 'User', user.id);

      return reply.send({ message: 'Password reset successful' });
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Validation failed' });
      app.log.error(error);
      return reply.code(500).send({ error: 'Internal server error' });
    }
  });
}
