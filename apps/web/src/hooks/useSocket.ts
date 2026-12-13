import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/store';
import { api } from '@/store/api';
import { setOnline, setOnlineUsers, setOffline } from '@/store/uiSlice';
import { setUser } from '@/store/authSlice';
import { setActiveWorkspace } from '@/store/workspaceSlice';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import type { TaskDTO, CommentDTO, NotificationDTO, UserDTO } from '@/lib/types';
import { registerSocketInvalidationHandlers } from '@/lib/socketEvents';

// Event names mirror SOCKET_EVENTS in @teamflow/shared (string literals keep the
// web build independent of shared rebuild timing; values are contract-fixed).
// Invalidation-only events (member/invite/project/billing/...) live in
// lib/socketEvents; payload events are handled here.
const EV = {
  TASK_CREATED: 'task:created', TASK_UPDATED: 'task:updated', TASK_MOVED: 'task:moved', TASK_DELETED: 'task:deleted',
  COMMENT_ADDED: 'comment:added', NOTIFICATION_NEW: 'notification:new',
  PRESENCE_ONLINE: 'presence:online', PRESENCE_OFFLINE: 'presence:offline',
  WORKSPACE_JOIN: 'workspace:join', WORKSPACE_JOINED: 'workspace:joined',
  MEMBER_REMOVED: 'member:removed', MEMBER_UPDATED: 'member:updated',
  WORKSPACE_DELETED: 'workspace:deleted', PROFILE_UPDATED: 'profile:updated',
} as const;

interface MemberPayload { workspaceId?: string; userId?: string; memberId?: string; role?: string }
interface ProfilePayload { userId?: string; user?: UserDTO }

let socket: Socket | null = null;
export function useSocket() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const accessToken = useAppSelector((s) => s.auth.accessToken);
  const userId = useAppSelector((s) => s.auth.user?.id ?? null);
  // BUG-5: join only with an id validated against the user's workspace list.
  const { activeId: workspaceId } = useActiveWorkspace();
  const locationRef = useRef(location.pathname);
  locationRef.current = location.pathname;

  useEffect(() => {
    if (!accessToken) return;
    const url = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:4000';
    const s = io(url, { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
    socket = s;
    // Join on every (re)connect: room membership is per-connection, so a
    // reconnect without re-joining silently stops all workspace events
    // (the "Team page needs a manual refresh" bug).
    s.on('connect', () => { if (workspaceId) s.emit(EV.WORKSPACE_JOIN, { workspaceId }); });

    // Leaving the active workspace involuntarily (removed by an admin, or
    // the workspace was deleted): refresh the workspace list, switch to a
    // remaining workspace when one exists, otherwise go to onboarding.
    let leaving = false;
    const leaveWorkspace = async (message: string) => {
      if (leaving) return;
      leaving = true;
      toast.error(message);
      try {
        const remaining = await dispatch(
          api.endpoints.getWorkspaces.initiate(undefined, { forceRefetch: true }),
        ).unwrap();
        const next = remaining.find((w) => w.id !== workspaceId);
        if (next) {
          dispatch(setActiveWorkspace(next.id));
          if (locationRef.current.startsWith('/app')) navigate('/app/dashboard');
        } else {
          dispatch(setActiveWorkspace(null));
          navigate('/onboarding/create-workspace');
        }
      } catch {
        dispatch(api.util.invalidateTags(['Workspace']));
        navigate('/app/dashboard');
      }
    };

    const upsertTask = (task: TaskDTO) => {
      dispatch(api.util.updateQueryData('getTasks', { projectId: task.projectId }, (draft) => {
        const idx = draft.items.findIndex((t) => t.id === task.id);
        if (idx >= 0) draft.items[idx] = task; else draft.items.push(task);
      }));
      // BUG-4/12: filtered views + progress/dashboard live in other cache entries.
      dispatch(api.util.invalidateTags(['Task', 'Dashboard', 'Project', 'Activity']));
    };
    s.on(EV.TASK_CREATED, ({ task }: { task: TaskDTO }) => upsertTask(task));
    s.on(EV.TASK_UPDATED, ({ task }: { task: TaskDTO }) => upsertTask(task));
    s.on(EV.TASK_MOVED, ({ task }: { task: TaskDTO }) => upsertTask(task));
    s.on(EV.TASK_DELETED, (payload: { task?: TaskDTO; taskId?: string; projectId?: string }) => {
      const taskId = payload.task?.id ?? payload.taskId;
      const projectId = payload.task?.projectId ?? payload.projectId;
      if (taskId && projectId) {
        dispatch(api.util.updateQueryData('getTasks', { projectId }, (draft) => { draft.items = draft.items.filter((t) => t.id !== taskId); }));
      }
      dispatch(api.util.invalidateTags(['Task', 'Dashboard', 'Project', 'Activity']));
    });
    s.on(EV.COMMENT_ADDED, ({ taskId, comment }: { taskId: string; comment: CommentDTO }) => {
      dispatch(api.util.updateQueryData('getComments', taskId, (draft) => { if (!draft.find((c) => c.id === comment.id)) draft.push(comment); }));
      dispatch(api.util.invalidateTags(['Comment', 'Task', 'Activity']));
    });
    s.on(EV.NOTIFICATION_NEW, ({ notification }: { notification: NotificationDTO }) => {
      void notification;
      dispatch(api.util.invalidateTags(['Notification']));
    });
    // Member/invite/project/billing/workspace/activity realtime: tag
    // invalidation only (see lib/socketEvents for the event -> tags map).
    registerSocketInvalidationHandlers(s, dispatch, api.util.invalidateTags);

    // Self-targeted reactions on top of the generic invalidation above.
    s.on(EV.MEMBER_REMOVED, (payload: MemberPayload) => {
      if (payload?.userId && payload.userId === userId && (!payload.workspaceId || payload.workspaceId === workspaceId)) {
        void leaveWorkspace('You were removed from this workspace.');
      }
    });
    s.on(EV.MEMBER_UPDATED, (payload: MemberPayload) => {
      if (payload?.userId && payload.userId === userId && payload.role) {
        toast.info(`Your workspace role is now ${payload.role}.`);
      }
    });
    s.on(EV.WORKSPACE_DELETED, (payload: { workspaceId?: string }) => {
      if (!payload?.workspaceId || payload.workspaceId === workspaceId) {
        void leaveWorkspace('This workspace was deleted.');
      }
    });
    s.on(EV.PROFILE_UPDATED, (payload: ProfilePayload) => {
      const targetId = payload?.user?.id ?? payload?.userId;
      if (targetId && targetId !== userId) return; // someone else; tag invalidation covers lists
      if (payload?.user?.id && payload.user.name && payload.user.email) {
        dispatch(setUser(payload.user));
      } else {
        dispatch(api.endpoints.getMe.initiate(undefined, { forceRefetch: true }))
          .unwrap()
          .then((me) => dispatch(setUser(me)))
          .catch(() => { /* keep current profile */ });
      }
    });
    // Presence snapshot on join, when the backend includes one (shape-tolerant).
    s.on(EV.WORKSPACE_JOINED, (payload: { onlineUserIds?: string[]; presence?: string[]; online?: string[] }) => {
      const ids = payload?.onlineUserIds ?? payload?.presence ?? payload?.online;
      if (Array.isArray(ids)) dispatch(setOnlineUsers(ids.filter((id): id is string => typeof id === 'string')));
    });
    s.on(EV.PRESENCE_ONLINE, ({ userId: onlineId }: { userId: string }) => dispatch(setOnline(onlineId)));
    s.on(EV.PRESENCE_OFFLINE, ({ userId: offlineId }: { userId: string }) => dispatch(setOffline(offlineId)));
    return () => { s.disconnect(); if (socket === s) socket = null; };
  }, [accessToken, workspaceId, userId, dispatch, navigate]);
  return socket;
}
