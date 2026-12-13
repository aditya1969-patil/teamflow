import type { TaskDTO, CommentDTO, NotificationDTO, ProjectDTO, WorkspaceDTO, InviteDTO, UserDTO } from './dto.js';
import type { Plan, PlanStatus } from './enums.js';

export const SOCKET_EVENTS = {
  TASK_CREATED: 'task:created',
  TASK_UPDATED: 'task:updated',
  TASK_MOVED: 'task:moved',
  TASK_DELETED: 'task:deleted',
  COMMENT_ADDED: 'comment:added',
  NOTIFICATION_NEW: 'notification:new',
  PRESENCE_ONLINE: 'presence:online',
  PRESENCE_OFFLINE: 'presence:offline',
  WORKSPACE_JOIN: 'workspace:join',
  WORKSPACE_JOINED: 'workspace:joined',
  WORKSPACE_UPDATED: 'workspace:updated',
  WORKSPACE_CREATED: 'workspace:created',
  WORKSPACE_DELETED: 'workspace:deleted',
  USER_UPDATED: 'user:updated',
  NOTIFICATION_READ: 'notification:read',
  NOTIFICATIONS_READ_ALL: 'notifications:read-all',
  MEMBER_JOINED: 'member:joined',
  MEMBER_REMOVED: 'member:removed',
  MEMBER_UPDATED: 'member:updated',
  // Invite lifecycle: Team page member + pending-invite lists refresh off
  // these (previously invite create/revoke emitted nothing, so the lists
  // needed a manual refresh).
  INVITE_CREATED: 'invite:created',
  INVITE_REVOKED: 'invite:revoked',
  INVITE_ACCEPTED: 'invite:accepted',
  INVITE_EXPIRED: 'invite:expired',
  INVITE_DECLINED: 'invite:declined',
  BILLING_UPDATED: 'billing:updated',
  COMMENT_DELETED: 'comment:deleted',
  ATTACHMENT_ADDED: 'attachment:added',
  ATTACHMENT_DELETED: 'attachment:deleted',
  PROJECT_CREATED: 'project:created',
  PROJECT_UPDATED: 'project:updated',
  PROJECT_DELETED: 'project:deleted',
  ACTIVITY_NEW: 'activity:new',
} as const;

export interface TaskEventPayload { task: TaskDTO; }
export interface TaskDeletedPayload { taskId: string; projectId: string; workspaceId: string; task: { id: string; projectId: string; workspaceId: string }; }
export interface CommentAddedPayload { taskId: string; comment: CommentDTO; }
export interface NotificationPayload { notification: NotificationDTO; }
export interface PresencePayload { userId: string; workspaceId: string; }
export interface WorkspaceJoinPayload { workspaceId: string; }
export interface MemberEventPayload { workspaceId: string; userId: string; memberId?: string; role?: string; }
export interface InviteEventPayload { workspaceId: string; inviteId: string; invite?: InviteDTO; userId?: string; }
export interface BillingEventPayload { workspaceId: string; plan: Plan; planStatus: PlanStatus; currentPeriodEnd: string | null; }
export interface CommentDeletedPayload { taskId: string; commentId: string; workspaceId: string; }
export interface AttachmentEventPayload { taskId: string; attachmentId: string; workspaceId: string; }
export interface ProjectEventPayload { workspaceId: string; projectId: string; project?: ProjectDTO; }
export interface ActivityEventPayload { workspaceId: string; projectId?: string | null; visibility: 'project' | 'audit'; actorId: string; }
export interface WorkspaceEventPayload { workspaceId: string; workspace: WorkspaceDTO; }
export interface WorkspaceDeletedPayload { workspaceId: string; }
export interface UserUpdatedPayload { userId: string; user: UserDTO; }
export interface NotificationReadPayload { userId: string; notificationId?: string; }
