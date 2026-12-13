import { Comment } from '../models/Comment.js';
import { commentDTO } from './mappers.js';
import { resolveTaskMembership } from './taskService.js';
import { getProjectMemberIds, assertProjectActive } from './projectService.js';
import { logActivity, notifyUsers } from './activityService.js';
import { emitToProjectAudience } from '../sockets/index.js';
import { notFound, forbidden, badRequest } from '../utils/errors.js';
import { canManage } from '../utils/helpers.js';
import { SOCKET_EVENTS } from '@teamflow/shared';

export async function listComments(taskId: string, userId: string) {
  const { workspaceId } = await resolveTaskMembership(taskId, userId);
  const comments = await Comment.find({ task: taskId, workspace: workspaceId }).populate('author', 'name email avatarUrl').sort({ createdAt: 1 });
  return comments.map((c) => commentDTO(c as never));
}

export async function createComment(taskId: string, userId: string, body: string, mentionUserIds: string[] = []) {
  const { task, project, workspaceId } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  // Identity-bound mentions (IMP-7): only explicitly selected project
  // members are notified. Free-text @names in the body never notify anyone.
  const mentions = [...new Set(mentionUserIds)];
  if (mentions.length) {
    const projectMemberIds = new Set(getProjectMemberIds(project as never));
    if (mentions.some((m) => !projectMemberIds.has(m))) {
      throw badRequest('Mentioned users must be members of this project');
    }
  }
  const comment = await Comment.create({ workspace: workspaceId, task: taskId, author: userId, body, mentions });
  const populated = await Comment.findById(comment._id).populate('author', 'name email avatarUrl');
  const dto = commentDTO(populated as never);
  const projectId = String(task.project);
  await logActivity({ workspaceId, projectId, taskId, actorId: userId, action: 'comment.added', message: `Commented on "${task.title}"` });

  const link = `/app/projects/${projectId}?task=${taskId}`;
  if (mentions.length) {
    await notifyUsers(mentions, { workspaceId, type: 'comment_mention', title: 'You were mentioned in a comment', body: body.slice(0, 140), link, excludeUserId: userId, metadata: { taskId, projectId, commentId: dto.id } });
  }
  const assigneeIds = (task.assignees as unknown[]).map(String);
  const assigneesToNotify = assigneeIds.filter((a) => !mentions.includes(a));
  if (assigneesToNotify.length) {
    await notifyUsers(assigneesToNotify, { workspaceId, type: 'comment_added', title: 'New comment on your task', body: body.slice(0, 140), link, excludeUserId: userId, metadata: { taskId, projectId, commentId: dto.id } });
  }
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.COMMENT_ADDED, { taskId, comment: dto });
  return dto;
}

export async function deleteComment(taskId: string, commentId: string, userId: string) {
  const { task, project, workspaceId, role } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  const comment = await Comment.findOne({ _id: commentId, task: taskId, workspace: workspaceId });
  if (!comment) throw notFound('Comment not found');
  // Authors may delete their own comments; Admin+ may delete any (IMP-4 v2).
  if (String(comment.author) !== userId && !canManage(role, 'admin')) {
    throw forbidden('Only the comment author or an admin can delete this comment');
  }
  await comment.deleteOne();
  await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'comment.deleted', message: `Deleted a comment on "${task.title}"`, visibility: 'audit' });
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.COMMENT_DELETED, { taskId, commentId, workspaceId });
}
