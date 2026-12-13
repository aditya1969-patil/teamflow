import mongoose from 'mongoose';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { Invite } from '../models/Invite.js';
import { Project } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { Comment } from '../models/Comment.js';
import { Attachment } from '../models/Attachment.js';
import { Activity } from '../models/Activity.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { Payment } from '../models/Payment.js';
import { assertMemberLimit, assertCanCreateWorkspace, applyLazyDowngrade } from './billingService.js';
import { notFound, forbidden, conflict, badRequest } from '../utils/errors.js';
import { sha256, randomToken } from '../utils/helpers.js';
import { createWorkspaceFor } from './authService.js';
import { workspaceDTO, memberDTO, inviteDTO, notificationDTO } from './mappers.js';
import { enqueue } from '../drivers/queue.js';
import { actionEmail } from '../drivers/mail.js';
import { env } from '../config/env.js';
import { logActivity } from './activityService.js';
import { emitToWorkspace, emitToUser } from '../sockets/index.js';
import { SOCKET_EVENTS, type Role } from '@teamflow/shared';

export async function createWorkspace(userId: string, name: string) {
  await assertCanCreateWorkspace(userId);
  const ws = await createWorkspaceFor(userId, name);
  return workspaceDTO(ws as never, 'owner', 1);
}

export async function listMyWorkspaces(userId: string) {
  const memberships = await WorkspaceMember.find({ user: userId }).populate('workspace');
  const out: ReturnType<typeof workspaceDTO>[] = [];
  for (const m of memberships) {
    // Reconcile an expired Pro period before the plan is shown anywhere.
    const ws = await applyLazyDowngrade(m.workspace as never);
    const memberCount = await WorkspaceMember.countDocuments({ workspace: String(ws._id) });
    out.push(workspaceDTO(ws as never, m.role as Role, memberCount));
  }
  return out;
}

export async function getWorkspace(workspaceId: string, myRole: Role) {
  const found = await Workspace.findById(workspaceId);
  if (!found) throw notFound('Workspace not found');
  const ws = await applyLazyDowngrade(found);
  const memberCount = await WorkspaceMember.countDocuments({ workspace: workspaceId });
  return workspaceDTO(ws as never, myRole, memberCount);
}

export async function updateWorkspace(workspaceId: string, name: string | undefined, myRole: Role, actorId?: string) {
  const ws = await Workspace.findById(workspaceId);
  if (!ws) throw notFound('Workspace not found');
  const renamed = !!name && name !== ws.name;
  if (name) ws.name = name;
  await ws.save();
  const memberCount = await WorkspaceMember.countDocuments({ workspace: workspaceId });
  const dto = workspaceDTO(ws as never, myRole, memberCount);
  if (renamed && actorId) {
    await logActivity({ workspaceId, actorId, action: 'workspace.updated', message: `Renamed workspace to "${ws.name}"` });
  }
  emitToWorkspace(workspaceId, SOCKET_EVENTS.WORKSPACE_UPDATED, { workspaceId, workspace: dto });
  return dto;
}

export async function deleteWorkspace(workspaceId: string) {
  const ws = await Workspace.findById(workspaceId);
  if (!ws) throw notFound('Workspace not found');
  // Capture members before the cascade so every affected client (not just
  // those currently in the workspace room) can leave/refresh its switcher.
  const memberRows = await WorkspaceMember.find({ workspace: workspaceId }).select('user');
  // Cascade tenant data
  await Promise.all([
    Task.deleteMany({ workspace: workspaceId }), Project.deleteMany({ workspace: workspaceId }),
    Comment.deleteMany({ workspace: workspaceId }), Attachment.deleteMany({ workspace: workspaceId }),
    Activity.deleteMany({ workspace: workspaceId }), Notification.deleteMany({ workspace: workspaceId }),
    Invite.deleteMany({ workspace: workspaceId }), WorkspaceMember.deleteMany({ workspace: workspaceId }),
    Payment.deleteMany({ workspace: workspaceId }),
  ]);
  await ws.deleteOne();
  emitToWorkspace(workspaceId, SOCKET_EVENTS.WORKSPACE_DELETED, { workspaceId });
  for (const m of memberRows) emitToUser(String(m.user), SOCKET_EVENTS.WORKSPACE_DELETED, { workspaceId });
}

export async function listMembers(workspaceId: string) {
  const members = await WorkspaceMember.find({ workspace: workspaceId }).populate('user', 'name email avatarUrl').sort({ createdAt: 1 });
  return members.map((m) => memberDTO(m as never));
}

export async function updateMemberRole(workspaceId: string, memberId: string, role: Role, actorRole: Role, actorId?: string) {
  const member = await WorkspaceMember.findOne({ _id: memberId, workspace: workspaceId });
  if (!member) throw notFound('Member not found');
  // Owner role is protected: nobody can demote/promote-to owner via this endpoint,
  // and only the owner can change another admin's role.
  if (member.role === 'owner') throw forbidden('The workspace owner role cannot be changed');
  if (role === 'owner') throw forbidden('Cannot assign the owner role');
  if (member.role === 'admin' && actorRole !== 'owner') throw forbidden('Only the owner can change an admin role');
  // Viewer -> billable role needs a free seat / Starter headroom; billable -> viewer frees a seat.
  if (member.role === 'viewer' && role !== 'viewer') await assertMemberLimit(workspaceId, role);
  member.role = role;
  await member.save();
  const populated = await WorkspaceMember.findById(member._id).populate('user', 'name email avatarUrl');
  const dto = memberDTO(populated as never);
  if (actorId) {
    await logActivity({ workspaceId, actorId, action: 'member.role_changed', message: `Changed ${dto.name || 'a member'}'s role to ${role}`, visibility: 'audit' });
  }
  emitToWorkspace(workspaceId, SOCKET_EVENTS.MEMBER_UPDATED, { workspaceId, userId: String(member.user), memberId: String(member._id), role });
  emitToUser(String(member.user), SOCKET_EVENTS.MEMBER_UPDATED, { workspaceId, userId: String(member.user), memberId: String(member._id), role });
  return dto;
}

export async function removeMember(workspaceId: string, memberId: string, actorRole: Role, actorId: string) {
  const member = await WorkspaceMember.findOne({ _id: memberId, workspace: workspaceId });
  if (!member) throw notFound('Member not found');
  if (member.role === 'owner') throw forbidden('The workspace owner cannot be removed');
  if (member.role === 'admin' && actorRole !== 'owner') throw forbidden('Only the owner can remove an admin');
  const removedUserId = String(member.user);
  await member.deleteOne();
  await logActivity({ workspaceId, actorId, action: 'member.removed', message: 'A member was removed from the workspace', visibility: 'audit' });
  emitToWorkspace(workspaceId, SOCKET_EVENTS.MEMBER_REMOVED, { workspaceId, userId: removedUserId, memberId });
  // The removed user may not be in the workspace room; their client must leave/refresh.
  emitToUser(removedUserId, SOCKET_EVENTS.MEMBER_REMOVED, { workspaceId, userId: removedUserId, memberId });
}


/*
 * Dual-channel invites: a registered invitee also gets an in-app
 * notification (Accept/Decline in Notifications) alongside the email link.
 * Both channels point at the SAME invite record, so whichever accepts
 * first wins and the other resolves gracefully. Resolving marks the
 * notification read + stamps the outcome so the UI drops the action
 * buttons live (notification:read invalidates the Notification tag).
 */
async function resolveInviteNotification(inviteId: string, outcome: string) {
  const notes = await Notification.find({ type: 'invite', 'metadata.inviteId': inviteId });
  for (const n of notes) {
    n.read = true;
    n.metadata = { ...(n.metadata ?? {}), inviteStatus: outcome };
    n.markModified('metadata');
    await n.save();
    emitToUser(String(n.user), SOCKET_EVENTS.NOTIFICATION_READ, { userId: String(n.user), notificationId: String(n._id) });
  }
}

export async function createInvite(workspaceId: string, inviterId: string, email: string, role: Role) {
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    const already = await WorkspaceMember.findOne({ workspace: workspaceId, user: existingUser._id });
    if (already) throw conflict('User is already a member of this workspace');
  }
  const pending = await Invite.findOne({ workspace: workspaceId, email, status: 'pending', expiresAt: { $gt: new Date() } });
  if (pending) throw conflict('A pending invite already exists for this email');
  await assertMemberLimit(workspaceId, role);
  const raw = randomToken();
  const invite = await Invite.create({
    workspace: workspaceId, email, role, tokenHash: sha256(raw), status: 'pending',
    invitedBy: inviterId, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  const ws = await Workspace.findById(workspaceId);
  const inviter = await User.findById(inviterId).select('name');
  const url = `${env.CLIENT_URL.split(',')[0]}/invite/accept?token=${raw}`;
  await enqueue('sendEmail', {
    to: email,
    ...actionEmail('invite', url, `You were invited to "${ws?.name ?? 'a workspace'}" as ${role}.`, {
      workspace_name: ws?.name ?? 'a workspace',
      inviter_name: inviter?.name ?? 'A teammate',
      role,
    }),
  });
  // In-app channel: only when the invite email belongs to a registered,
  // verified user (legacy grandfathered users have registrationPending
  // unset/false). Created directly, NOT via notifyUsers — that helper
  // filters to workspace members and the invitee is not one yet.
  if (existingUser && existingUser.registrationPending !== true) {
    const note = await Notification.create({
      user: existingUser._id, workspace: workspaceId, type: 'invite',
      title: 'Workspace invitation',
      body: `${inviter?.name ?? 'A teammate'} invited you to join "${ws?.name ?? 'a workspace'}" as ${role}.`,
      link: '/app/notifications',
      metadata: { inviteId: String(invite._id), workspaceId, workspaceName: ws?.name ?? '', role, inviterName: inviter?.name ?? '', inviteStatus: 'pending' },
    });
    emitToUser(String(existingUser._id), SOCKET_EVENTS.NOTIFICATION_NEW, { notification: notificationDTO(note as never) });
  }
  const dto = inviteDTO(invite as never);
  // Whole workspace room, actor included: every open Team page (inviter's too)
  // refreshes its pending-invites list without a manual reload.
  emitToWorkspace(workspaceId, SOCKET_EVENTS.INVITE_CREATED, { workspaceId, inviteId: dto.id, invite: dto });
  return dto;
}

export async function listInvites(workspaceId: string) {
  // BUG-6: only pending, unexpired invites belong in the pending list.
  const invites = await Invite.find({ workspace: workspaceId, status: 'pending', expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
  return invites.map((i) => inviteDTO(i as never));
}

export async function revokeInvite(workspaceId: string, inviteId: string) {
  const invite = await Invite.findOne({ _id: inviteId, workspace: workspaceId });
  if (!invite) throw notFound('Invite not found');
  invite.status = 'revoked';
  await invite.save();
  await resolveInviteNotification(inviteId, 'revoked');
  emitToWorkspace(workspaceId, SOCKET_EVENTS.INVITE_REVOKED, { workspaceId, inviteId });
}

type InviteDoc = InstanceType<typeof Invite>;

/** Shared accept core for both channels (email token + in-app notification). */
async function acceptInviteRecord(invite: InviteDoc, userId: string, userEmail: string) {
  if (invite.expiresAt < new Date()) {
    invite.status = 'expired'; await invite.save();
    await resolveInviteNotification(String(invite._id), 'expired');
    emitToWorkspace(String(invite.workspace), SOCKET_EVENTS.INVITE_EXPIRED, { workspaceId: String(invite.workspace), inviteId: String(invite._id) });
    throw badRequest('Invite has expired');
  }
  // Invite is bound to the invited email — a leaked link / another user's
  // notification cannot be used by a different account.
  if (invite.email.toLowerCase() !== userEmail.toLowerCase()) throw forbidden('This invite was issued to a different email address');
  const already = await WorkspaceMember.findOne({ workspace: invite.workspace, user: userId });
  if (already) {
    invite.status = 'accepted'; await invite.save();
    await resolveInviteNotification(String(invite._id), 'accepted');
    throw conflict('You are already a member of this workspace');
  }
  await assertMemberLimit(String(invite.workspace), invite.role as Role);
  await WorkspaceMember.create({ workspace: invite.workspace, user: userId, role: invite.role });
  // Accepting an email-bound invite proves mailbox ownership.
  await User.updateOne({ _id: userId }, { emailVerified: true, registrationPending: false });
  invite.status = 'accepted';
  await invite.save();
  await resolveInviteNotification(String(invite._id), 'accepted');
  const ws = await Workspace.findById(invite.workspace);
  await logActivity({ workspaceId: String(invite.workspace), actorId: userId, action: 'member.joined', message: `${userEmail} joined the workspace` });
  emitToWorkspace(String(invite.workspace), SOCKET_EVENTS.MEMBER_JOINED, { workspaceId: String(invite.workspace), userId, role: invite.role });
  emitToWorkspace(String(invite.workspace), SOCKET_EVENTS.INVITE_ACCEPTED, { workspaceId: String(invite.workspace), inviteId: String(invite._id), userId });
  emitToUser(userId, SOCKET_EVENTS.MEMBER_JOINED, { workspaceId: String(invite.workspace), userId, role: invite.role });
  return workspaceDTO(ws as never, invite.role as Role);
}

export async function acceptInvite(userId: string, userEmail: string, token: string) {
  const invite = await Invite.findOne({ tokenHash: sha256(token), status: 'pending' });
  // Already accepted/declined/revoked via the in-app channel lands here too:
  // graceful message instead of a confusing "invalid".
  if (!invite) throw badRequest('This invite link is no longer valid — it may already have been accepted or declined.');
  return acceptInviteRecord(invite, userId, userEmail);
}

/** Accept from the in-app notification (no token; email match is the proof). */
export async function acceptInviteById(userId: string, userEmail: string, inviteId: string) {
  if (!isValidId(inviteId)) throw notFound('Invite not found');
  const invite = await Invite.findById(inviteId);
  if (!invite) throw notFound('Invite not found');
  if (invite.email.toLowerCase() !== userEmail.toLowerCase()) throw forbidden('This invite was issued to a different email address');
  if (invite.status !== 'pending') {
    await resolveInviteNotification(inviteId, invite.status);
    throw badRequest(`This invite has already been ${invite.status}.`);
  }
  return acceptInviteRecord(invite, userId, userEmail);
}

/** Decline from the in-app notification. Email link dies with it. */
export async function declineInvite(userId: string, userEmail: string, inviteId: string) {
  if (!isValidId(inviteId)) throw notFound('Invite not found');
  const invite = await Invite.findById(inviteId);
  if (!invite) throw notFound('Invite not found');
  if (invite.email.toLowerCase() !== userEmail.toLowerCase()) throw forbidden('This invite was issued to a different email address');
  if (invite.status !== 'pending') {
    await resolveInviteNotification(inviteId, invite.status);
    throw badRequest(`This invite has already been ${invite.status}.`);
  }
  invite.status = 'declined';
  await invite.save();
  await resolveInviteNotification(inviteId, 'declined');
  emitToWorkspace(String(invite.workspace), SOCKET_EVENTS.INVITE_DECLINED, { workspaceId: String(invite.workspace), inviteId, userId });
  return { declined: true };
}

export function isValidId(id: string) { return mongoose.isValidObjectId(id); }
