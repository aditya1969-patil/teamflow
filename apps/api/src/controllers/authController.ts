import type { Request, Response } from 'express';
import * as auth from '../services/authService.js';
import { ok } from '../utils/helpers.js';
import { badRequest } from '../utils/errors.js';
import { REFRESH_COOKIE, refreshCookieOptions } from '../utils/tokens.js';

function setRefresh(res: Response, token: string) { res.cookie(REFRESH_COOKIE, token, refreshCookieOptions()); }

export async function register(req: Request, res: Response) {
  // v2: registration only starts OTP verification — no tokens/cookie yet.
  return ok(res, await auth.register(req.body), 201);
}
export async function verifyOtp(req: Request, res: Response) {
  const result = await auth.verifyOtp(req.body);
  setRefresh(res, result.refreshToken);
  return ok(res, { accessToken: result.accessToken, user: result.user });
}
export async function resendOtp(req: Request, res: Response) {
  return ok(res, await auth.resendOtp(req.body.email));
}
export async function login(req: Request, res: Response) {
  const result = await auth.login(req.body);
  setRefresh(res, result.refreshToken);
  return ok(res, { accessToken: result.accessToken, user: result.user });
}
export async function refresh(req: Request, res: Response) {
  const result = await auth.refresh(req.cookies?.[REFRESH_COOKIE]);
  setRefresh(res, result.refreshToken);
  return ok(res, { accessToken: result.accessToken, user: result.user });
}
export async function logout(req: Request, res: Response) {
  await auth.logout(req.cookies?.[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  return ok(res, { loggedOut: true });
}
export async function forgotPassword(req: Request, res: Response) {
  await auth.forgotPassword(req.body.email);
  return ok(res, { sent: true });
}
export async function resetPassword(req: Request, res: Response) {
  await auth.resetPassword(req.body.token, req.body.password);
  return ok(res, { reset: true });
}
export async function verifyEmail(req: Request, res: Response) {
  const user = await auth.verifyEmail(req.body.token);
  return ok(res, { user });
}
export async function me(req: Request, res: Response) {
  return ok(res, await auth.me(req.userId!));
}
export async function updateMe(req: Request, res: Response) {
  return ok(res, await auth.updateMe(req.userId!, req.body));
}
export async function setAvatar(req: Request, res: Response) {
  if (!req.file) throw badRequest('No file uploaded (field name must be "file")');
  return ok(res, await auth.setAvatar(req.userId!, req.file));
}
export async function removeAvatar(req: Request, res: Response) {
  return ok(res, await auth.removeAvatar(req.userId!));
}
