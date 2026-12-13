import { registerHandler } from '../drivers/queue.js';
import { sendMail, type MailMessage } from '../drivers/mail.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { Notification } from '../models/Notification.js';
import { emitToUser, emitToWorkspace } from '../sockets/index.js';
import { Invite } from '../models/Invite.js';
import { SOCKET_EVENTS } from '@teamflow/shared';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { notificationDTO } from '../services/mappers.js';

/*
 * Due reminders (BUG-8): only assignees are reminded — an unassigned task
 * due soon reminds nobody (documented behaviour; assignment is ownership).
 * Dedupe: skip when an unread due_reminder already exists for the same
 * user + task, so startup/hourly runs never double-notify. Once the user
 * reads the reminder, a later run may remind again while still due soon.
 */
export async function runDueReminders(): Promise<number> {
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tasks = await Task.find({ status: { $ne: 'done' }, dueDate: { $gte: now, $lte: in24h } });
  let sent = 0;
  for (const task of tasks) {
    const taskId = String(task._id);
    const projectId = String(task.project);
    for (const assignee of task.assignees) {
      const existing = await Notification.exists({
        user: assignee, type: 'due_reminder', read: false, 'metadata.taskId': taskId,
      });
      if (existing) continue;
      const n = await Notification.create({
        user: assignee, workspace: task.workspace, type: 'due_reminder',
        title: 'Task due soon', body: `"${task.title}" is due within 24 hours`,
        link: `/app/projects/${projectId}?task=${taskId}`,
        metadata: { taskId, projectId },
      });
      emitToUser(String(assignee), SOCKET_EVENTS.NOTIFICATION_NEW, { notification: notificationDTO(n as never) });
      sent++;
    }
  }
  return sent;
}

/*
 * OTP registration cleanup: pending (never-verified) accounts older than 24h
 * are deleted so the email can register afresh. Gated on registrationPending
 * — legacy users with emailVerified=false are never touched.
 */
export async function deleteStaleUnverifiedUsers(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const stale = await User.find({ registrationPending: true, emailVerified: false, createdAt: { $lt: cutoff } }).select('_id');
  if (!stale.length) return 0;
  const ids = stale.map((u) => u._id);
  await RefreshToken.deleteMany({ user: { $in: ids } });
  const res = await User.deleteMany({ _id: { $in: ids } });
  return res.deletedCount ?? 0;
}

/*
 * Invite expiry sweep: pending invites past expiresAt flip to 'expired' and
 * emit invite:expired so open Team pages drop them without a manual refresh
 * (listInvites already filters them, but nothing told connected clients).
 */
export async function expireStaleInvites(): Promise<number> {
  const stale = await Invite.find({ status: 'pending', expiresAt: { $lt: new Date() } }).select('_id workspace');
  for (const invite of stale) {
    invite.status = 'expired';
    await invite.save();
    emitToWorkspace(String(invite.workspace), SOCKET_EVENTS.INVITE_EXPIRED, {
      workspaceId: String(invite.workspace), inviteId: String(invite._id),
    });
  }
  return stale.length;
}

export function initJobs() {
  registerHandler('sendEmail', async (p) => { await sendMail(p as unknown as MailMessage); });
  registerHandler('notifyUsers', async (p) => {
    const userIds = (p.userIds as string[]) ?? [];
    for (const userId of userIds) {
      const n = await Notification.create({
        user: userId, workspace: (p.workspaceId as string) ?? null, type: p.type as never,
        title: String(p.title ?? 'Notification'), body: String(p.body ?? ''), link: (p.link as string) ?? null,
        metadata: (p.metadata as Record<string, unknown>) ?? {},
      });
      emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_NEW, { notification: notificationDTO(n as never) });
    }
  });
  registerHandler('dueReminders', async () => { await runDueReminders(); });
  registerHandler('cleanupUnverifiedUsers', async () => { await deleteStaleUnverifiedUsers(); });
  registerHandler('expireStaleInvites', async () => { await expireStaleInvites(); });

  if (env.NODE_ENV !== 'test') {
    // Run once shortly after startup so same-day due tasks remind promptly.
    const startup = setTimeout(() => {
      runDueReminders().catch((e) => logger.error({ err: e }, 'dueReminders failed'));
      deleteStaleUnverifiedUsers().catch((e) => logger.error({ err: e }, 'cleanupUnverifiedUsers failed'));
      expireStaleInvites().catch((e) => logger.error({ err: e }, 'expireStaleInvites failed'));
    }, 5000);
    startup.unref();
  }
  if (env.NODE_ENV !== 'test') {
    // In-process scheduler: hourly.
    const timer = setInterval(() => {
      runDueReminders().catch((e) => logger.error({ err: e }, 'dueReminders failed'));
      deleteStaleUnverifiedUsers().catch((e) => logger.error({ err: e }, 'cleanupUnverifiedUsers failed'));
      expireStaleInvites().catch((e) => logger.error({ err: e }, 'expireStaleInvites failed'));
    }, 60 * 60 * 1000);
    timer.unref();
  }
}
