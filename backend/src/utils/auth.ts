import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import { FastifyReply } from 'fastify';
import { env } from '../config/env';

export const hashPassword = async (password: string): Promise<string> => {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
};

export const comparePassword = async (password: string, hash: string): Promise<boolean> => {
  return bcrypt.compare(password, hash);
};

export const generateTokens = (userId: string, role: string) => {
  const accessToken = jwt.sign({ userId, role }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES as jwt.SignOptions['expiresIn'],
  });

  const refreshToken = jwt.sign({ userId, role }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES as jwt.SignOptions['expiresIn'],
  });

  return { accessToken, refreshToken };
};

export const verifyAccessToken = (token: string) => {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as { userId: string, role: string, iat?: number };
};

/** True if a token issued at `iatSeconds` predates the user's last password change. */
export const issuedBeforePasswordChange = (iatSeconds: number | undefined, passwordChangedAt: Date | null): boolean => {
  if (!passwordChangedAt) return false;
  if (!iatSeconds) return true;
  // iat has 1-second resolution; tokens from the same second as the change are allowed.
  return iatSeconds < Math.floor(passwordChangedAt.getTime() / 1000);
};

export const verifyRefreshToken = (token: string) => {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as { userId: string, role: string, iat?: number };
};

/** The refresh cookie is only sent to /api/auth/refresh. */
export const setRefreshCookie = (reply: FastifyReply, refreshToken: string) =>
  reply.setCookie('refresh_token', refreshToken, {
    path: '/api/auth/refresh',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60, // seconds
  });
