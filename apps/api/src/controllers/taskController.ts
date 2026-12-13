import type { Request, Response } from 'express';
import * as tasks from '../services/taskService.js';
import * as comments from '../services/commentService.js';
import * as attachments from '../services/attachmentService.js';
import * as misc from '../services/miscService.js';
import { ok, parsePagination, paginated } from '../utils/helpers.js';
import { badRequest } from '../utils/errors.js';

export const getTask = async (req: Request, res: Response) => ok(res, await tasks.getTask(String(req.params.taskId), req.userId!));
export const updateTask = async (req: Request, res: Response) => ok(res, await tasks.updateTask(String(req.params.taskId), req.userId!, req.body));
export const deleteTask = async (req: Request, res: Response) => { await tasks.deleteTask(String(req.params.taskId), req.userId!); return ok(res, { deleted: true }); };
export const moveTask = async (req: Request, res: Response) => ok(res, await tasks.moveTask(String(req.params.taskId), req.userId!, req.body.status, req.body.position));
export const updateSubtask = async (req: Request, res: Response) => ok(res, await tasks.updateSubtask(String(req.params.taskId), req.userId!, String(req.params.subtaskId), req.body.done));
export const listComments = async (req: Request, res: Response) => ok(res, await comments.listComments(String(req.params.taskId), req.userId!));
export const createComment = async (req: Request, res: Response) => ok(res, await comments.createComment(String(req.params.taskId), req.userId!, req.body.body, req.body.mentionUserIds ?? []), 201);
export const deleteComment = async (req: Request, res: Response) => { await comments.deleteComment(String(req.params.taskId), String(req.params.commentId), req.userId!); return ok(res, { deleted: true }); };
export async function uploadAttachment(req: Request, res: Response) {
  if (!req.file) throw badRequest('No file uploaded (field name must be "file")');
  return ok(res, await attachments.uploadAttachment(String(req.params.taskId), req.userId!, req.file), 201);
}
export const listAttachments = async (req: Request, res: Response) => ok(res, await attachments.listAttachments(String(req.params.taskId), req.userId!));
export const deleteAttachment = async (req: Request, res: Response) => { await attachments.deleteAttachment(String(req.params.attachmentId), req.userId!); return ok(res, { deleted: true }); };
export async function downloadAttachment(req: Request, res: Response) {
  const result = await attachments.downloadAttachment(String(req.params.attachmentId), req.userId!);
  if (result.kind === 'redirect') return ok(res, { url: result.url });
  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.fileName.replace(/"/g, '')}"`);
  return res.sendFile(result.filePath);
}

export async function listNotifications(req: Request, res: Response) {
  const { page, limit } = parsePagination(req);
  const r = await misc.listNotifications(req.userId!, page, limit);
  return ok(res, paginated(r.items, r.total, page, limit));
}
export const markRead = async (req: Request, res: Response) => ok(res, await misc.markNotificationRead(req.userId!, String(req.params.id)));
export const readAll = async (req: Request, res: Response) => { await misc.markAllRead(req.userId!); return ok(res, { readAll: true }); };
export const unreadCount = async (req: Request, res: Response) => ok(res, { count: await misc.unreadCount(req.userId!) });
