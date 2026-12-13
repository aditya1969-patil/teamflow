import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env, isTest } from './config/env.js';
import { logger } from './utils/logger.js';
import { requestId, notFoundHandler, errorHandler } from './middleware/error.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { authRouter } from './routes/auth.js';
import { workspaceRouter, inviteRouter } from './routes/workspaces.js';
import { projectRouter } from './routes/projects.js';
import { taskRouter, attachmentRouter, notificationRouter } from './routes/tasks.js';
import { avatarsDir } from './drivers/storage.js';
import { asyncHandler } from './utils/helpers.js';
import { razorpayWebhook } from './controllers/billingController.js';

const startedAt = Date.now();
function health(_req: express.Request, res: express.Response) {
  // Health uses the plain contract shape (no envelope) for load-balancer checks.
  res.json({ status: 'ok', uptime: Math.floor((Date.now() - startedAt) / 1000), timestamp: new Date().toISOString() });
}

/** App factory — separate from server.ts listen() so Supertest can use it without binding a port. */
export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  const origins = env.CLIENT_URL.split(',').map((s) => s.trim());
  app.use(cors({ origin: origins, credentials: true }));
  app.use(requestId);
  // Razorpay webhook MUST see the raw body for HMAC verification, so it is
  // mounted with express.raw BEFORE the JSON parser (re-serialised JSON
  // would not match the signature). No auth/rate-limit: Razorpay signs it.
  app.post('/api/v1/billing/webhook', express.raw({ type: 'application/json', limit: '1mb' }), asyncHandler(razorpayWebhook));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (!isTest) app.use(pinoHttp({
    logger,
    genReqId: (req) => (req as express.Request).requestId ?? '',
    // One concise line per request; never dump req/res objects, headers or bodies.
    serializers: { req: () => undefined, res: () => undefined },
    customSuccessMessage: (req, res, responseTime) => `${req.method} ${(req as express.Request).originalUrl ?? req.url} ${res.statusCode} ${Math.round(responseTime)}ms`,
    customErrorMessage: (req, res, err) => `${req.method} ${(req as express.Request).originalUrl ?? req.url} ${res.statusCode} ${err.message}`,
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  }));
  // Only avatars are public. Task attachments are served exclusively via
  // the authenticated GET /api/v1/attachments/:id/download route (BUG-10).
  app.use('/uploads/avatars', express.static(avatarsDir));

  app.get('/health', health);
  const api = express.Router();
  api.use(apiLimiter);
  api.get('/health', health);
  api.use('/auth', authRouter);
  api.use('/workspaces', workspaceRouter);
  api.use('/invites', inviteRouter);
  api.use('/projects', projectRouter);
  api.use('/tasks', taskRouter);
  api.use('/attachments', attachmentRouter);
  api.use('/notifications', notificationRouter);
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
