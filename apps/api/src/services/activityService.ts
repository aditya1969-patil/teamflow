import { Activity } from '../models/Activity.js';
import { Notification } from '../models/Notification.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { emitToUser, emitToWorkspace, getIO } from '../sockets/index.js';
import { Project } from '../models/Project.js';
import { SOCKET_EVENTS, type NotificationType } from '@teamflow/shared';
import { notificationDTO } from './mappers.js';

export type ActivityVisibility = 'project' | 'audit';

export async function logActivity(input: { workspaceId: string; projectId?: string | null; taskId?: string | null; actorId: string; action: string; message: string; metadata?: Record<string, unknown>; visibility?: ActivityVisibility }) {
  const visibility = input.visibility ?? 'project';
  await Activity.create({ workspace: input.workspaceId, project: input.projectId ?? null, task: input.taskId ?? null, actor: input.actorId, action: input.action, message: input.message, visibility, metadata: input.metadata ?? {} });
  if (!getIO()) return;
  const payload = {
    workspaceId: input.workspaceId,
    projectId: input.projectId ?? null,
    taskId: input.taskId ?? null,
    visibility,
    actorId: input.actorId,
    action: input.action,
  };
  /*
   * Entitlement-filtered emit: audit entries go ONLY to the actor +
   * Owner/Admin user rooms. Project entries for a PUBLIC project (Model C)
   * and workspace-level entries go to the whole room; private-project
   * entries only to project members + Owner/Admin. Broadcasting everything
   * and filtering client-side would leak the existence/timing of audit
   * actions and private projects to plain Members.
   */
  if (visibility === 'project' && !input.projectId) {
    emitToWorkspace(input.workspaceId, SOCKET_EVENTS.ACTIVITY_NEW, payload);
    return;
  }
  const entitled = new Set<string>([input.actorId]);
  const admins = await WorkspaceMember.find({ workspace: input.workspaceId, role: { $in: ['owner', 'admin'] } }).select('user');
  for (const m of admins) entitled.add(String(m.user));
  if (visibility === 'project' && input.projectId) {
    const project = await Project.findById(input.projectId).select('members createdBy visibility');
    if (project && project.visibility !== 'private') {
      emitToWorkspace(input.workspaceId, SOCKET_EVENTS.ACTIVITY_NEW, payload);
      return;
    }
    if (project) {
      for (const m of project.members ?? []) entitled.add(String(m));
      if (project.createdBy) entitled.add(String(project.createdBy));
    }
  }
  for (const userId of entitled) emitToUser(userId, SOCKET_EVENTS.ACTIVITY_NEW, payload);
}

export async function notifyUsers(userIds: string[], input: { workspaceId?: string | null; type: NotificationType; title: string; body?: string; link?: string | null; metadata?: Record<string, unknown>; excludeUserId?: string }) {
  let targets = [...new Set(userIds)].filter((u) => u && u !== input.excludeUserId);
  // Defence in depth (BUG-11): never notify users outside the workspace,
  // even if a caller passes a foreign id.
  if (input.workspaceId && targets.length) {
    const members = await WorkspaceMember.find({ workspace: input.workspaceId, user: { $in: targets } }).select('user');
    const memberIds = new Set(members.map((m) => String(m.user)));
    targets = targets.filter((u) => memberIds.has(u));
  }
  const created: { _id: unknown }[] = [];
  for (const userId of targets) {
    const n = await Notification.create({ user: userId, workspace: input.workspaceId ?? null, type: input.type, title: input.title, body: input.body ?? '', link: input.link ?? null, metadata: input.metadata ?? {} });
    emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_NEW, { notification: notificationDTO(n as never) });
    created.push(n);
  }
  return created;
}
