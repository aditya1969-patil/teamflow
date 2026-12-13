import type { Request, Response } from 'express';
import * as ws from '../services/workspaceService.js';
import * as dash from '../services/dashboardService.js';
import * as misc from '../services/miscService.js';
import { ok, parsePagination, paginated } from '../utils/helpers.js';
import { User } from '../models/User.js';
import { notFound } from '../utils/errors.js';

export const createWorkspace = async (req: Request, res: Response) => ok(res, await ws.createWorkspace(req.userId!, req.body.name), 201);
export const listWorkspaces = async (req: Request, res: Response) => ok(res, await ws.listMyWorkspaces(req.userId!));
export const getWorkspace = async (req: Request, res: Response) => ok(res, await ws.getWorkspace(req.workspaceId!, req.membership!.role));
export const updateWorkspace = async (req: Request, res: Response) => ok(res, await ws.updateWorkspace(req.workspaceId!, req.body.name, req.membership!.role, req.userId!));
export const deleteWorkspace = async (req: Request, res: Response) => { await ws.deleteWorkspace(req.workspaceId!); return ok(res, { deleted: true }); };
export const listMembers = async (req: Request, res: Response) => ok(res, await ws.listMembers(req.workspaceId!));
export const updateMemberRole = async (req: Request, res: Response) => ok(res, await ws.updateMemberRole(req.workspaceId!, String(req.params.memberId), req.body.role, req.membership!.role, req.userId!));
export const removeMember = async (req: Request, res: Response) => { await ws.removeMember(req.workspaceId!, String(req.params.memberId), req.membership!.role, req.userId!); return ok(res, { removed: true }); };
export const createInvite = async (req: Request, res: Response) => ok(res, await ws.createInvite(req.workspaceId!, req.userId!, req.body.email, req.body.role ?? 'member'), 201);
export const listInvites = async (req: Request, res: Response) => ok(res, await ws.listInvites(req.workspaceId!));
export const revokeInvite = async (req: Request, res: Response) => { await ws.revokeInvite(req.workspaceId!, String(req.params.inviteId)); return ok(res, { revoked: true }); };
export async function acceptInvite(req: Request, res: Response) {
  const user = await User.findById(req.userId!);
  if (!user) throw notFound('User not found');
  return ok(res, await ws.acceptInvite(req.userId!, user.email, req.body.token));
}
// In-app invite notification actions (no token; service checks email match).
export async function acceptInviteById(req: Request, res: Response) {
  const user = await User.findById(req.userId!);
  if (!user) throw notFound('User not found');
  return ok(res, await ws.acceptInviteById(req.userId!, user.email, String(req.params.inviteId)));
}
export async function declineInvite(req: Request, res: Response) {
  const user = await User.findById(req.userId!);
  if (!user) throw notFound('User not found');
  return ok(res, await ws.declineInvite(req.userId!, user.email, String(req.params.inviteId)));
}
export const dashboard = async (req: Request, res: Response) => ok(res, await dash.getDashboard(req.workspaceId!, req.userId!, req.membership!.role));
export const analytics = async (req: Request, res: Response) => ok(res, await dash.getAnalytics(req.workspaceId!, String(req.query.range ?? '4w'), req.userId!, req.membership!.role));
export const search = async (req: Request, res: Response) => ok(res, await misc.searchWorkspace(req.workspaceId!, String(req.query.q ?? ''), req.userId!, req.membership!.role));
export const activity = async (req: Request, res: Response) => {
  const { page, limit } = parsePagination(req);
  const r = await misc.workspaceActivity(req.workspaceId!, req.userId!, req.membership!.role, page, limit, {
    actorId: req.query.actorId as string | undefined,
    action: req.query.action as string | undefined,
    projectId: req.query.projectId as string | undefined,
  });
  return ok(res, paginated(r.items, r.total, page, limit));
};
