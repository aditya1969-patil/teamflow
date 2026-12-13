import fs from 'node:fs/promises';
import { Attachment } from '../models/Attachment.js';
import { notFound, forbidden } from '../utils/errors.js';
import { attachmentDTO } from './mappers.js';
import { resolveTaskMembership, canEditTask } from './taskService.js';
import { assertProjectActive } from './projectService.js';
import { storeFile, deleteFile, signedAttachmentUrl, localAttachmentPath } from '../drivers/storage.js';
import { logActivity } from './activityService.js';
import { canManage } from '../utils/helpers.js';
import { SOCKET_EVENTS, type Role } from '@teamflow/shared';
import { emitToProjectAudience } from '../sockets/index.js';

export const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'application/zip', 'application/x-zip-compressed',
]);

export async function uploadAttachment(taskId: string, userId: string, file: Express.Multer.File) {
  const { task, project, workspaceId, role } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  // IMP-4: uploads are for task editors (assignee/creator/Admin+).
  if (!canEditTask(task as never, userId, role)) throw forbidden('You can only add attachments to tasks assigned to you');
  const stored = await storeFile(file.buffer, file.originalname, file.mimetype);
  const att = await Attachment.create({
    workspace: workspaceId, task: taskId, fileName: file.originalname, url: stored.url,
    storageKey: stored.storageKey, storageResourceType: stored.resourceType,
    mimeType: file.mimetype, size: file.size, uploadedBy: userId,
  });
  await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'attachment.added', message: `Attached "${file.originalname}" to "${task.title}"` });
  const populated = await Attachment.findById(att._id).populate('uploadedBy', 'name email avatarUrl');
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.ATTACHMENT_ADDED, { taskId, attachmentId: String(att._id), workspaceId });
  return attachmentDTO(populated as never);
}

export async function listAttachments(taskId: string, userId: string) {
  const { workspaceId } = await resolveTaskMembership(taskId, userId);
  const atts = await Attachment.find({ task: taskId, workspace: workspaceId }).populate('uploadedBy', 'name email avatarUrl').sort({ createdAt: -1 });
  return atts.map((a) => attachmentDTO(a as never));
}

export async function deleteAttachment(attachmentId: string, userId: string) {
  const att = await Attachment.findById(attachmentId);
  if (!att) throw notFound('Attachment not found');
  const { task, project, role, workspaceId } = await resolveTaskMembership(String(att.task), userId);
  assertProjectActive(project as never);
  if (String(att.uploadedBy) !== userId && !canManage(role as Role, 'admin')) throw forbidden('Only the uploader or an admin can delete this attachment');
  await deleteFile(att.storageKey, att.storageResourceType);
  await att.deleteOne();
  await logActivity({ workspaceId, projectId: String(task.project), taskId: String(att.task), actorId: userId, action: 'attachment.deleted', message: `Removed attachment "${att.fileName}" from "${task.title}"`, visibility: 'audit' });
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.ATTACHMENT_DELETED, { taskId: String(att.task), attachmentId, workspaceId });
}

export type AttachmentDownload =
  | { kind: 'redirect'; url: string }
  | { kind: 'local'; filePath: string; fileName: string; mimeType: string };

/**
 * BUG-10/13: downloads require workspace + project membership.
 * Cloudinary assets return a short-lived signed URL; local files are
 * streamed by the controller. Legacy public Cloudinary URLs (uploaded
 * before authenticated storage) are returned as-is after the same checks.
 */
export async function downloadAttachment(attachmentId: string, userId: string): Promise<AttachmentDownload> {
  const att = await Attachment.findById(attachmentId);
  if (!att) throw notFound('Attachment not found');
  await resolveTaskMembership(String(att.task), userId);
  if (att.url.startsWith('http')) {
    if (att.url.includes('/authenticated/')) {
      return { kind: 'redirect', url: signedAttachmentUrl(att.storageKey, att.storageResourceType) };
    }
    return { kind: 'redirect', url: att.url };
  }
  const filePath = localAttachmentPath(att.storageKey);
  try {
    await fs.access(filePath);
  } catch {
    throw notFound('Attachment file not found');
  }
  return { kind: 'local', filePath, fileName: att.fileName, mimeType: att.mimeType };
}
