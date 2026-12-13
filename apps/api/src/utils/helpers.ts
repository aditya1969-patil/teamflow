import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { ROLE_RANK, type Role } from '@teamflow/shared';

export const asyncHandler = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res, next).catch(next); };

export function ok<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ success: true, data });
}

export function parsePagination(req: Request) {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
  return { page, limit, skip: (page - 1) * limit };
}
export function paginated<T>(items: T[], total: number, page: number, limit: number) {
  return { items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
/** Wrap an in-memory list in the paginated contract shape. Without page/limit query params, returns all items as a single page (e.g. board task lists). */
export function paginateList<T>(req: Request, all: T[]) {
  if (req.query.page === undefined && req.query.limit === undefined) {
    return paginated(all, all.length, 1, Math.max(all.length, 1));
  }
  const { page, limit, skip } = parsePagination(req);
  return paginated(all.slice(skip, skip + limit), all.length, page, limit);
}

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('hex');
export const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';

/** RBAC helper (unit-tested): true when `role` meets `minimum`. */
export function canManage(role: Role | undefined, minimum: Role): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
export function hasAnyRole(role: Role | undefined, roles: Role[]): boolean {
  return !!role && roles.includes(role);
}

/**
 * Task ordering — fractional positions.
 * Each column is ordered by `position` ascending. Moving a task between two
 * neighbours assigns the midpoint, so a move touches ONE document instead of
 * reindexing the whole column. Gap used when inserting at an edge.
 * Edge case: after many midpoint insertions floats can lose precision; the
 * service reindexes the column (positions 1000, 2000, ...) when the gap
 * between neighbours becomes < 1e-6. See taskService.moveTask.
 */
export const POSITION_GAP = 1000;
export function computeNewPosition(before: number | null, after: number | null): number {
  if (before === null && after === null) return POSITION_GAP;
  if (before === null) return (after as number) - POSITION_GAP;
  if (after === null) return before + POSITION_GAP;
  return (before + after) / 2;
}

// Mentions are identity-bound: the client sends explicitly selected
// mentionUserIds (see createCommentSchema) and the server validates them
// against project membership. Free-text @name substring matching was removed
// (IMP-7) — a half-typed name must never notify the wrong person.
