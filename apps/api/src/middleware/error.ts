import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { ApiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function requestId(req: Request, res: Response, next: NextFunction) {
  req.requestId = crypto.randomUUID();
  res.setHeader('x-request-id', req.requestId);
  next();
}
export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}
 
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, details: err.details } });
  }
  // Multer file-size errors
  if (err && typeof err === 'object' && (err as { code?: string }).code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ success: false, error: { code: 'FILE_TOO_LARGE', message: 'File exceeds the maximum upload size' } });
  }
  logger.error({ err, requestId: req.requestId }, 'Unhandled error');
  return res.status(500).json({ success: false, error: { code: 'INTERNAL', message: 'Internal server error' } });
}
