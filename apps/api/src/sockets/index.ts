import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { SOCKET_EVENTS } from '@teamflow/shared';
import { logger } from '../utils/logger.js';

let io: Server | null = null;
// Presence: socket counts per user (a user may have several tabs), in-memory
// in this single API process.
const socketCounts = new Map<string, number>();

export function setIO(instance: Server) { io = instance; }
export function getIO(): Server | null { return io; }

/** Typed emit helpers — services call these, never io directly. */
export const emitToWorkspace = (workspaceId: string, event: string, payload: unknown) => io?.to(`workspace:${workspaceId}`).emit(event, payload);
export const emitToUser = (userId: string, event: string, payload: unknown) => io?.to(`user:${userId}`).emit(event, payload);

/*
 * Model C project-audience emit. Public projects (incl. legacy docs with no
 * visibility field) broadcast to the workspace room as before. Private
 * project events go ONLY to project members + creator + Owner/Admin user
 * rooms — broadcasting them workspace-wide would leak private project/task
 * payloads to non-member browsers even though the UI filters them out.
 */
export async function emitToProjectAudience(
  workspaceId: string,
  project: { visibility?: unknown; members?: unknown[]; createdBy?: unknown } | null | undefined,
  event: string,
  payload: unknown,
): Promise<void> {
  if (!io) return;
  if (!project || project.visibility !== 'private') {
    emitToWorkspace(workspaceId, event, payload);
    return;
  }
  const entitled = new Set<string>(((project.members as unknown[]) ?? []).map((m) => String((m as { _id?: unknown })?._id ?? m)));
  if (project.createdBy) entitled.add(String((project.createdBy as { _id?: unknown })?._id ?? project.createdBy));
  const admins = await WorkspaceMember.find({ workspace: workspaceId, role: { $in: ['owner', 'admin'] } }).select('user');
  for (const m of admins) entitled.add(String(m.user));
  for (const userId of entitled) emitToUser(userId, event, payload);
}

/*
 * Socket auth: client connects with { auth: { token: <access JWT> } }.
 * Handshake verifies the JWT exactly like HTTP middleware. workspace:join
 * is verified against WorkspaceMember before joining the workspace room —
 * a socket can never listen to a tenant it does not belong to.
 */
export async function attachSocket(httpServer: HttpServer): Promise<Server> {
  const origins = env.CLIENT_URL.split(',').map((s) => s.trim());
  io = new Server(httpServer, { cors: { origin: origins, credentials: true } });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('Unauthorized'));
    try { socket.data.userId = verifyAccessToken(token).sub; next(); }
    catch { next(new Error('Unauthorized')); }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;
    socket.join(`user:${userId}`);
    socketCounts.set(userId, (socketCounts.get(userId) ?? 0) + 1);

    socket.on(SOCKET_EVENTS.WORKSPACE_JOIN, async (payload: { workspaceId?: string }) => {
      const workspaceId = payload?.workspaceId;
      if (!workspaceId) return;
      const membership = await WorkspaceMember.findOne({ workspace: workspaceId, user: userId });
      if (!membership) { socket.emit('error', { message: 'Not a workspace member' }); return; }
      socket.join(`workspace:${workspaceId}`);
      socket.data.workspaceId = workspaceId;
      // Presence snapshot: who is already online in this workspace, so a
      // late joiner sees teammates Online immediately instead of waiting
      // for their next join.
      const roomSockets = await io!.in(`workspace:${workspaceId}`).fetchSockets();
      const onlineUserIds = [...new Set(roomSockets.map((s) => s.data.userId as string).filter(Boolean))];
      socket.emit(SOCKET_EVENTS.WORKSPACE_JOINED, { workspaceId, onlineUserIds });
      emitToWorkspace(workspaceId, SOCKET_EVENTS.PRESENCE_ONLINE, { userId, workspaceId });
    });

    socket.on('disconnect', () => {
      const remaining = (socketCounts.get(userId) ?? 1) - 1;
      if (remaining <= 0) {
        socketCounts.delete(userId);
        const ws = socket.data.workspaceId as string | undefined;
        if (ws) emitToWorkspace(ws, SOCKET_EVENTS.PRESENCE_OFFLINE, { userId, workspaceId: ws });
      } else socketCounts.set(userId, remaining);
    });
  });
  logger.info('Socket.io attached');
  return io;
}
