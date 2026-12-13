import { rateLimit } from 'express-rate-limit';
import { isTest } from '../config/env.js';
import type { RequestHandler } from 'express';

/*
 * In-memory rate limiting (express-rate-limit default store). Counters live
 * in this process, which matches the single-instance deployment.
 */
export function createRateLimiter(windowMs = 15 * 60 * 1000, max = 300): RequestHandler {
  if (isTest) return (_req, _res, next) => next();
  return rateLimit({
    windowMs, max, standardHeaders: true, legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
  });
}
export const authLimiter = createRateLimiter(15 * 60 * 1000, 50);
/** Stricter limiter for OTP verify/resend (code guessing + mail spam). */
export const otpLimiter = createRateLimiter(15 * 60 * 1000, 20);
export const apiLimiter = createRateLimiter(15 * 60 * 1000, 600);
