import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { sha256, randomToken } from './helpers.js';
import { RefreshToken } from '../models/RefreshToken.js';
import type { Types } from 'mongoose';

/*
 * Token strategy:
 * - Access token: short-lived JWT (15m) in response body; stateless.
 * - Refresh token: opaque random value in an httpOnly cookie; only its
 *   SHA-256 hash is stored. Each refresh ROTATES it: the old record is
 *   revoked and linked via `replacedBy`. If a revoked token is presented
 *   again (reuse — likely theft), the whole token family for that user is
 *   revoked, forcing re-login everywhere.
 */
export function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_EXPIRES as jwt.SignOptions['expiresIn'] });
}
export function verifyAccessToken(token: string): { sub: string } {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub: string };
}

export async function issueRefreshToken(userId: Types.ObjectId | string): Promise<string> {
  const raw = randomToken();
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
  await RefreshToken.create({ user: userId, tokenHash: sha256(raw), expiresAt });
  return raw;
}

export const REFRESH_COOKIE = 'refreshToken';
export function refreshCookieOptions() {
  // SameSite=None is required for cross-site deployments (web on Vercel, API on
  // Render) and must be paired with Secure. Locally/same-site, Lax is safer.
  const sameSite = env.COOKIE_SAMESITE ?? (env.NODE_ENV === 'production' ? 'none' : 'lax');
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || sameSite === 'none',
    sameSite,
    path: '/api/v1/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  };
}
