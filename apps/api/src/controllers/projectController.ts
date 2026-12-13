import type { Request, Response } from 'express';
import * as projects from '../services/projectService.js';
import * as tasks from '../services/taskService.js';
import * as misc from '../services/miscService.js';
import { ok, parsePagination, paginated, paginateList } from '../utils/helpers.js';

export const createProject = async (req: Request, res: Response) => ok(res, await projects.createProject(req.workspaceId!, req.userId!, req.membership!.role, req.body), 201);
export async function listProjects(req: Request, res: Response) {
  const { page, limit } = parsePagination(req);
  const r = await projects.listProjects(req.workspaceId!, req.userId!, req.membership!.role, { search: req.query.search as string, status: req.query.status as string, page, limit, sort: req.query.sort as string });
  return ok(res, paginated(r.items, r.total, page, limit));
}
export const getProject = async (req: Request, res: Response) => ok(res, await projects.getProject(String(req.params.projectId), req.userId!));
export const updateProject = async (req: Request, res: Response) => ok(res, await projects.updateProject(String(req.params.projectId), req.userId!, req.body));
export const deleteProject = async (req: Request, res: Response) => { await projects.deleteProject(String(req.params.projectId), req.userId!); return ok(res, { deleted: true }); };
export const archiveProject = async (req: Request, res: Response) => ok(res, await projects.archiveProject(String(req.params.projectId), req.userId!));
export const listProjectTasks = async (req: Request, res: Response) => ok(res, paginateList(req, await tasks.listTasks(String(req.params.projectId), req.userId!, req.query as Record<string, string | undefined>)));
export const createTask = async (req: Request, res: Response) => ok(res, await tasks.createTask(String(req.params.projectId), req.userId!, req.body), 201);
export const projectActivity = async (req: Request, res: Response) => {
  const { page, limit } = parsePagination(req);
  const r = await misc.projectActivity(String(req.params.projectId), req.userId!, page, limit, {
    actorId: req.query.actorId as string | undefined,
    action: req.query.action as string | undefined,
  });
  return ok(res, paginated(r.items, r.total, page, limit));
};
