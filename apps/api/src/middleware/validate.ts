import type { Request, Response, NextFunction } from 'express';
import { z, type ZodType } from 'zod';
import { badRequest } from '../utils/errors.js';

export function validate(schema: ZodType, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) return next(badRequest('Validation failed', z.flattenError(result.error).fieldErrors));
    if (source === 'body') req.body = result.data;
    next();
  };
}
