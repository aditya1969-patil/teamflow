import { Notification } from '../models/Notification.js';
import { Activity } from '../models/Activity.js';
import { Task } from '../models/Task.js';
import { Project } from '../models/Project.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { notFound } from '../utils/errors.js';
import { notificationDTO, activityDTO, taskDTO, projectDTO, memberDTO } from './mappers.js';
import { resolveProjectMembership, getVisibleProjectIds, visibleProjectFilter, hydrateProjectMembers } from './projectService.js';
import { Comment } from '../models/Comment.js';
import { Attachment } from '../models/Attachment.js';
import { SOCKET_EVENTS, type Role } from '@teamflow/shared';
import { emitToUser } from '../sockets/index.js';

export async function listNotifications(userId: string, page: number, limit: number) {
  const total = await Notification.countDocuments({ user: userId });
  const items = await Notification.find({ user: userId }).sort({ read: 1, createdAt: -1 }).skip((page - 1) * limit).limit(limit);
  return { items: items.map((n) => notificationDTO(n as never)), total };
}
export async function markNotificationRead(userId: string, id: string) {
  const n = await Notification.findOneAndUpdate({ _id: id, user: userId }, { read: true }, { returnDocument: 'after' });
  if (!n) throw notFound('Notification not found');
  // Sync unread badge/list across the same user's other tabs/devices.
  emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_READ, { userId, notificationId: id });
  return notificationDTO(n as never);
}
export async function markAllRead(userId: string) {
  await Notification.updateMany({ user: userId, read: false }, { read: true });
  emitToUser(userId, SOCKET_EVENTS.NOTIFICATIONS_READ_ALL, { userId });
}
export async function unreadCount(userId: string) {
  return Notification.countDocuments({ user: userId, read: false });
}

// Legacy activities predate the visibility field; treat missing as 'project'.
const PROJECT_CLASS = { $or: [{ visibility: 'project' }, { visibility: { $exists: false } }] };

/*
 * Activity visibility. Owner/Admin see everything. A Member sees:
 * - project-class entries for projects they may see (Model C: public +
 *   their private ones; full history, Jira-style),
 * - project-class workspace-level entries (project = null, e.g. member.joined),
 * - audit entries only when they are the actor.
 */
export async function activityVisibilityFilter(workspaceId: string, userId: string, role: Role): Promise<Record<string, unknown> | null> {
  if ((role !== 'member' && role !== 'viewer')) return null;
  const projectIds = await getVisibleProjectIds(workspaceId, userId);
  return {
    $or: [
      { $and: [PROJECT_CLASS, { $or: [{ project: { $in: projectIds } }, { project: null }] }] },
      { visibility: 'audit', actor: userId },
    ],
  };
}

export interface ActivityFilters { actorId?: string; action?: string; projectId?: string; }

export async function workspaceActivity(workspaceId: string, userId: string, role: Role, page: number, limit: number, filters: ActivityFilters = {}) {
  const filter: Record<string, unknown> = { workspace: workspaceId };
  if (filters.actorId) filter.actor = filters.actorId;
  if (filters.action) filter.action = filters.action;
  if (filters.projectId) filter.project = filters.projectId;
  const visibility = await activityVisibilityFilter(workspaceId, userId, role);
  if (visibility) filter.$and = [visibility];
  const total = await Activity.countDocuments(filter);
  const items = await Activity.find(filter).populate('actor', 'name email avatarUrl').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit);
  return { items: items.map((a) => activityDTO(a as never)), total };
}

export async function projectActivity(projectId: string, userId: string, page: number, limit: number, filters: ActivityFilters = {}) {
  const { workspaceId, role } = await resolveProjectMembership(projectId, userId);
  const filter: Record<string, unknown> = { workspace: workspaceId, project: projectId };
  if (filters.actorId) filter.actor = filters.actorId;
  if (filters.action) filter.action = filters.action;
  // Project membership is already verified; Members still only see
  // project-class entries plus their own audit entries.
  if ((role === 'member' || role === 'viewer')) {
    filter.$or = [PROJECT_CLASS, { visibility: 'audit', actor: userId }];
  }
  const total = await Activity.countDocuments(filter);
  const items = await Activity.find(filter).populate('actor', 'name email avatarUrl').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit);
  return { items: items.map((a) => activityDTO(a as never)), total };
}

export async function searchWorkspace(workspaceId: string, q: string, userId: string, role: Role) {
  const regex = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  // Model C: search is scoped to the projects a Member may see.
  const memberProjectIds = (role === 'member' || role === 'viewer') ? await getVisibleProjectIds(workspaceId, userId) : null;
  const taskFilter: Record<string, unknown> = { workspace: workspaceId, $or: [{ title: regex }, { description: regex }] };
  if (memberProjectIds) taskFilter.project = { $in: memberProjectIds };
  const projectFilter: Record<string, unknown> = { workspace: workspaceId, $or: [{ name: regex }, { description: regex }] };
  if ((role === 'member' || role === 'viewer')) projectFilter.$and = [visibleProjectFilter(userId)];
  const [tasks, projects, members] = await Promise.all([
    Task.find(taskFilter).populate('assignees', 'name email avatarUrl').populate('completedBy', 'name').populate('completionHistory.by', 'name').limit(10),
    Project.find(projectFilter).populate('members', 'name email avatarUrl').populate('createdBy', 'name email avatarUrl').limit(10),
    WorkspaceMember.find({ workspace: workspaceId }).populate({ path: 'user', match: { $or: [{ name: regex }, { email: regex }] }, select: 'name email avatarUrl' }),
  ]);
  const taskDTOs = [];
  for (const t of tasks) {
    const [commentCount, attachmentCount] = await Promise.all([Comment.countDocuments({ task: t._id }), Attachment.countDocuments({ task: t._id })]);
    taskDTOs.push(taskDTO(t as never, { commentCount, attachmentCount }));
  }
  return {
    tasks: taskDTOs,
    projects: (await hydrateProjectMembers(projects)).map((p) => projectDTO(p as never)),
    members: members.filter((m) => m.user).map((m) => memberDTO(m as never)),
  };
}
