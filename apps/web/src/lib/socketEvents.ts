/**
 * Socket events that only need RTK Query tag invalidation (no payload
 * handling). Event names mirror SOCKET_EVENTS in @teamflow/shared; invite
 * and billing variants are included ahead of the backend emitting them so
 * the Team/Billing pages update live as soon as those events land.
 * Invites share the Member tag (getInvites provides Member + Invite), and
 * member/invite changes also affect workspace member counts and billing
 * usage, hence Workspace/Billing in those rows.
 */
export type ApiTag =
  | 'Workspace' | 'Member' | 'Invite' | 'Project' | 'Task' | 'Me'
  | 'Comment' | 'Notification' | 'Dashboard' | 'Activity' | 'Billing';

export const SOCKET_INVALIDATION_TAGS: Record<string, ApiTag[]> = {
  // Invites / members: Team page list, pending invites, member counts,
  // assignee options, billing usage.
  'invite:created': ['Member', 'Invite', 'Workspace', 'Billing'],
  'invite:revoked': ['Member', 'Invite', 'Workspace', 'Billing'],
  'invite:deleted': ['Member', 'Invite', 'Workspace', 'Billing'],
  'invite:accepted': ['Member', 'Invite', 'Workspace', 'Billing', 'Dashboard', 'Project'],
  'invite:expired': ['Member', 'Invite', 'Workspace', 'Billing'],
  'invite:declined': ['Member', 'Invite', 'Workspace', 'Billing'],
  'member:joined': ['Member', 'Invite', 'Workspace', 'Billing', 'Dashboard'],
  'member:removed': ['Member', 'Invite', 'Workspace', 'Billing', 'Dashboard', 'Project'],
  'member:updated': ['Member', 'Workspace', 'Project', 'Dashboard'],
  'member:role-changed': ['Member', 'Workspace', 'Project', 'Dashboard'],
  'member:role_changed': ['Member', 'Workspace', 'Project', 'Dashboard'],
  // Projects: list, board member options, dashboard counts, billing usage.
  'project:created': ['Project', 'Dashboard', 'Billing', 'Activity'],
  'project:updated': ['Project', 'Dashboard', 'Billing', 'Activity'],
  'project:deleted': ['Project', 'Dashboard', 'Billing', 'Activity'],
  // Billing: plan state after checkout/webhook/cancel on any client.
  'billing:updated': ['Billing', 'Workspace'],
  'billing:changed': ['Billing', 'Workspace'],
  // Workspace lifecycle (deleted/created names assumed; updated is in shared).
  'workspace:updated': ['Workspace', 'Billing'],
  'workspace:deleted': ['Workspace', 'Member', 'Invite', 'Project', 'Dashboard', 'Billing', 'Activity'],
  'workspace:created': ['Workspace'],
  // Activity, comments, attachments (drawer tabs + task counts).
  'activity:new': ['Dashboard', 'Activity'],
  'comment:deleted': ['Comment', 'Task', 'Activity'],
  'attachment:added': ['Task', 'Activity'],
  'attachment:deleted': ['Task', 'Activity'],
  // Notification read-sync from another browser/device of the same user
  // (names assumed; notification:new is handled with payload in useSocket).
  'notification:read': ['Notification'],
  'notifications:read-all': ['Notification'],
  'notification:read-all': ['Notification'],
  'notifications:read': ['Notification'],
  // Profile name/avatar changes appear in member lists, assignees, comments.
  'profile:updated': ['Me', 'Member', 'Task', 'Comment', 'Project', 'Dashboard', 'Activity'],
  'user:updated': ['Me', 'Member', 'Task', 'Comment', 'Project', 'Dashboard', 'Activity'],
};

export function tagsForSocketEvent(event: string): ApiTag[] | null {
  return SOCKET_INVALIDATION_TAGS[event] ?? null;
}

export interface SocketLike {
  on: (event: string, handler: (payload: unknown) => void) => unknown;
}

/**
 * Register invalidation handlers for every known event on a socket.
 * `invalidateTags` is api.util.invalidateTags, injected so this stays
 * unit-testable without the store.
 */
export function registerSocketInvalidationHandlers(
  socket: SocketLike,
  dispatch: (action: unknown) => unknown,
  invalidateTags: (tags: ApiTag[]) => unknown,
): void {
  for (const [event, tags] of Object.entries(SOCKET_INVALIDATION_TAGS)) {
    socket.on(event, () => { dispatch(invalidateTags(tags)); });
  }
}
