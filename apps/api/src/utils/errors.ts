export class ApiError extends Error {
  status: number; code: string; details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}
export const badRequest = (m = 'Bad request', d?: unknown) => new ApiError(400, 'BAD_REQUEST', m, d);
export const unauthorized = (m = 'Unauthorized') => new ApiError(401, 'UNAUTHORIZED', m);
export const forbidden = (m = 'Forbidden') => new ApiError(403, 'FORBIDDEN', m);
export const notFound = (m = 'Not found') => new ApiError(404, 'NOT_FOUND', m);
export const conflict = (m = 'Conflict') => new ApiError(409, 'CONFLICT', m);
export const apiError = (status: number, code: string, m: string, d?: unknown) => new ApiError(status, code, m, d);
/** 402: workspace plan limit hit (project/member caps on Starter). */
export const planLimit = (m: string) => new ApiError(402, 'PLAN_LIMIT', m);
export const tooManyRequests = (m = 'Too many requests', d?: unknown) => new ApiError(429, 'RATE_LIMITED', m, d);
