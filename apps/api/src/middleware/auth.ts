import type { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/tokens.js';
import { unauthorized, forbidden, notFound } from '../utils/errors.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { canManage } from '../utils/helpers.js';
import type { Role } from '@teamflow/shared';
import mongoose from 'mongoose';

/** Bearer JWT authentication. Socket handshake uses the same verifier. */
export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(unauthorized('Missing access token'));
  try {
    const payload = verifyAccessToken(header.slice(7));
    req.userId = payload.sub;
    next();
  } catch { next(unauthorized('Invalid or expired access token')); }
}

/*
 * Tenant scoping: every workspace-scoped route runs this middleware.
 * It resolves the workspace id (route param, or derived from a project/task
 * by earlier middleware) and verifies a WorkspaceMember row exists for the
 * caller. Services additionally filter every query by workspaceId, so even a
 * guessed ObjectId from another tenant returns nothing (404, not data).
 */
export function requireWorkspaceMember(param = 'workspaceId') {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const workspaceId = String(req.params[param] ?? req.workspaceId ?? '');
      if (!workspaceId || !mongoose.isValidObjectId(workspaceId)) return next(notFound('Workspace not found'));
      const membership = await WorkspaceMember.findOne({ workspace: workspaceId, user: req.userId });
      if (!membership) return next(forbidden('You are not a member of this workspace'));
      req.workspaceId = workspaceId;
      req.membership = { id: String(membership._id), role: membership.role as Role, workspaceId, userId: String(membership.user) };
      next();
    } catch (e) { next(e); }
  };
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.membership) return next(forbidden('Workspace membership required'));
    if (!roles.includes(req.membership.role)) return next(forbidden('Insufficient role for this action'));
    next();
  };
}
export function requireMinRole(minimum: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.membership || !canManage(req.membership.role, minimum)) return next(forbidden('Insufficient role for this action'));
    next();
  };
}
