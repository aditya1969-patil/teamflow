import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../utils/helpers.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { authLimiter, otpLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/authController.js';
import { badRequest } from '../utils/errors.js';
import { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, verifyEmailSchema, updateMeSchema, verifyOtpSchema, resendOtpSchema } from '@teamflow/shared';

const AVATAR_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (AVATAR_MIME.has(file.mimetype)) cb(null, true);
    else cb(badRequest('Avatar must be an image (PNG, JPEG, GIF or WebP)'));
  },
});

export const authRouter = Router();
authRouter.post('/register', authLimiter, validate(registerSchema), asyncHandler(c.register));
authRouter.post('/verify-otp', otpLimiter, validate(verifyOtpSchema), asyncHandler(c.verifyOtp));
authRouter.post('/resend-otp', otpLimiter, validate(resendOtpSchema), asyncHandler(c.resendOtp));
authRouter.post('/login', authLimiter, validate(loginSchema), asyncHandler(c.login));
authRouter.post('/refresh', asyncHandler(c.refresh));
authRouter.post('/logout', asyncHandler(c.logout));
authRouter.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), asyncHandler(c.forgotPassword));
authRouter.post('/reset-password', authLimiter, validate(resetPasswordSchema), asyncHandler(c.resetPassword));
authRouter.post('/verify-email', validate(verifyEmailSchema), asyncHandler(c.verifyEmail));
authRouter.get('/me', authenticate, asyncHandler(c.me));
authRouter.patch('/me', authenticate, validate(updateMeSchema), asyncHandler(c.updateMe));
authRouter.post('/me/avatar', authenticate, avatarUpload.single('file'), asyncHandler(c.setAvatar));
authRouter.delete('/me/avatar', authenticate, asyncHandler(c.removeAvatar));
