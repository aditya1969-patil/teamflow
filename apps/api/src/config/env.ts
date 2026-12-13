import 'dotenv/config';
import { z } from 'zod';

// Fail-fast env validation: bad config crashes at boot, not mid-request.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['fatal','error','warn','info','debug','trace','silent']).optional()),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/teamflow'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-me-32chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-me-32chars'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(30),
  CLIENT_URL: z.string().default('http://localhost:5173'),
  // Refresh-cookie SameSite: 'lax' for same-site/local dev; set 'none' when the
  // web app and API live on different sites in production (e.g. Vercel + Render).
  COOKIE_SAMESITE: z.enum(['lax', 'none', 'strict']).optional(),
  // EmailJS (optional, server-side REST): OTP/invite/reset mail via the
  // account owner's connected Gmail — no verified domain needed. Without
  // these, mail falls back to the console driver (dev only links).
  EMAILJS_SERVICE_ID: z.string().optional().default(''),
  EMAILJS_PUBLIC_KEY: z.string().optional().default(''),
  EMAILJS_PRIVATE_KEY: z.string().optional().default(''),
  EMAILJS_TEMPLATE_OTP: z.string().optional().default(''),
  EMAILJS_TEMPLATE_INVITE: z.string().optional().default(''),
  EMAILJS_TEMPLATE_GENERIC: z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  // Razorpay billing (optional): without the key pair, checkout returns
  // 503 BILLING_NOT_CONFIGURED and the app otherwise runs normally.
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', z.flattenError(parsed.error).fieldErrors);
  throw new Error('Invalid environment configuration');
}
if (parsed.data.NODE_ENV === 'production') {
  if (parsed.data.JWT_ACCESS_SECRET.startsWith('dev-') || parsed.data.JWT_REFRESH_SECRET.startsWith('dev-')) {
    throw new Error('JWT secrets must be set in production');
  }
}
export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
