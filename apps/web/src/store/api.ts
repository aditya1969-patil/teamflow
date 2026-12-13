import { createApi, fetchBaseQuery, type BaseQueryFn, type FetchArgs, type FetchBaseQueryError } from '@reduxjs/toolkit/query/react';
import type { ActivityDTO, AnalyticsDTO, AttachmentDTO, AuthTokenPayload, BillingCheckoutDTO, BillingDTO, CommentDTO, DashboardDTO, InviteDTO, MemberDTO, NotificationDTO, Paginated, ProjectDTO, RegisterOtpResponse, ResendOtpResponse, SearchDTO, TaskDTO, TaskStatus, UserDTO, WorkspaceDTO } from '@/lib/types';
import { setAccessToken, logout } from './authSlice';

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1';
interface RootStateLike { auth: { accessToken: string | null } }

const rawBaseQuery = fetchBaseQuery({
  baseUrl, credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootStateLike).auth.accessToken;
    if (token) headers.set('authorization', `Bearer ${token}`);
    return headers;
  },
});

function unwrap<T>(response: { success: boolean; data: T }): T { return response.data; }
function unwrapList<T>(response: { success: boolean; data: Paginated<T> }): Paginated<T> { return response.data; }

interface RefreshPayload { accessToken: string; user: UserDTO }

/*
 * Single-flight refresh: concurrent callers (StrictMode double-effect,
 * parallel 401 reauth, upload retry) share ONE in-flight /auth/refresh.
 * Without this, the loser's already-rotated cookie looks like token reuse
 * to the server and every session gets revoked.
 */
let refreshInFlight: Promise<RefreshPayload | null> | null = null;

export function refreshSessionOnce(
  api: Parameters<BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>>[1],
  extraOptions: Parameters<BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>>[2] | undefined,
): Promise<RefreshPayload | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refresh = await rawBaseQuery({ url: '/auth/refresh', method: 'POST' }, api, extraOptions ?? {});
      const data = (refresh.data as { data?: RefreshPayload } | undefined)?.data;
      if (data?.accessToken) { api.dispatch(setAccessToken(data.accessToken)); return data; }
      return null;
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status === 401) {
    const url = typeof args === 'string' ? args : args.url;
    if (!url.includes('/auth/refresh') && !url.includes('/auth/login') && !url.includes('/auth/register') && !url.includes('/auth/verify-otp') && !url.includes('/auth/resend-otp')) {
      const refreshed = await refreshSessionOnce(api, extraOptions);
      if (refreshed) result = await rawBaseQuery(args, api, extraOptions);
      else api.dispatch(logout());
    }
  }
  return result;
};

export const apiBaseUrl = baseUrl;

/** BUG-10/13: open an attachment through the authenticated download route.
 * JSON response -> signed URL; otherwise stream the file as a blob. */
export async function openAttachment(attachmentId: string, accessToken: string | null): Promise<void> {
  // Open the tab synchronously in the click handler so popup blockers allow it.
  const win = window.open('', '_blank');
  const res = await fetch(`${baseUrl}/attachments/${attachmentId}/download`, {
    credentials: 'include',
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : undefined,
  });
  if (!res.ok) {
    win?.close();
    let message = 'Could not open this attachment';
    try { const body = await res.json() as { error?: { message?: string } }; if (body?.error?.message) message = body.error.message; } catch { /* keep fallback */ }
    throw { data: { error: { message } } };
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const body = await res.json() as { data?: { url?: string }; url?: string };
    const url = body.data?.url ?? body.url;
    if (!url) { win?.close(); throw { data: { error: { message: 'Could not open this attachment' } } }; }
    if (win) { win.opener = null; win.location.href = url; } else window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  if (win) { win.opener = null; win.location.href = objectUrl; } else window.open(objectUrl, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

function xhrUpload(taskId: string, file: File, accessToken: string | null, onProgress?: (pct: number) => void): Promise<{ data: AttachmentDTO } | { error: FetchBaseQueryError }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const fd = new FormData(); fd.append('file', file);
    xhr.open('POST', `${baseUrl}/tasks/${taskId}/attachments`);
    xhr.withCredentials = true;
    if (accessToken) xhr.setRequestHeader('authorization', `Bearer ${accessToken}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let parsed: { success?: boolean; data?: AttachmentDTO; error?: { message?: string } } = {};
      try { parsed = JSON.parse(xhr.responseText) as typeof parsed; } catch { /* non-JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && parsed.data) resolve({ data: parsed.data });
      else resolve({ error: { status: xhr.status, data: parsed } as FetchBaseQueryError });
    };
    xhr.onerror = () => resolve({ error: { status: 'FETCH_ERROR', error: 'Network error during upload' } as FetchBaseQueryError });
    xhr.send(fd);
  });
}

export const api = createApi({
  reducerPath: 'api', baseQuery: baseQueryWithReauth,
  tagTypes: ['Workspace', 'Member', 'Invite', 'Project', 'Task', 'Comment', 'Notification', 'Dashboard', 'Activity', 'Billing', 'Me'],
  endpoints: (build) => ({
    // Auth
    // v2: register no longer returns tokens — it emails a 6-digit OTP.
    register: build.mutation<RegisterOtpResponse, { name: string; email: string; password: string; workspaceName?: string }>({ query: (body) => ({ url: '/auth/register', method: 'POST', body }), transformResponse: unwrap }),
    verifyOtp: build.mutation<AuthTokenPayload, { email: string; otp: string }>({ query: (body) => ({ url: '/auth/verify-otp', method: 'POST', body }), transformResponse: unwrap }),
    resendOtp: build.mutation<ResendOtpResponse, { email: string }>({ query: (body) => ({ url: '/auth/resend-otp', method: 'POST', body }), transformResponse: unwrap }),
    login: build.mutation<AuthTokenPayload, { email: string; password: string }>({ query: (body) => ({ url: '/auth/login', method: 'POST', body }), transformResponse: unwrap }),
    refresh: build.mutation<{ accessToken: string; user: UserDTO }, void>({
      async queryFn(_arg, queryApi, extraOptions) {
        const data = await refreshSessionOnce(queryApi, extraOptions);
        return data ? { data } : { error: { status: 401, data: { error: { message: 'Session expired' } } } as FetchBaseQueryError };
      },
    }),
    logout: build.mutation<void, void>({ query: () => ({ url: '/auth/logout', method: 'POST' }) }),
    forgotPassword: build.mutation<void, { email: string }>({ query: (body) => ({ url: '/auth/forgot-password', method: 'POST', body }) }),
    resetPassword: build.mutation<void, { token: string; password: string }>({ query: (body) => ({ url: '/auth/reset-password', method: 'POST', body }) }),
    verifyEmail: build.mutation<void, { token: string }>({ query: (body) => ({ url: '/auth/verify-email', method: 'POST', body }) }),
    getMe: build.query<UserDTO, void>({ query: () => '/auth/me', transformResponse: unwrap, providesTags: ['Me'] }),
    // ASSUMPTION: PATCH /auth/me {name} — coordinator to add to backend (not in original contract).
    updateMe: build.mutation<UserDTO, { name: string }>({ query: (body) => ({ url: '/auth/me', method: 'PATCH', body }), transformResponse: unwrap, invalidatesTags: ['Me', 'Member', 'Task', 'Comment', 'Project', 'Dashboard', 'Activity'] }),
    uploadAvatar: build.mutation<UserDTO, File>({ query: (file) => { const fd = new FormData(); fd.append('file', file); return { url: '/auth/me/avatar', method: 'POST', body: fd }; }, transformResponse: unwrap, invalidatesTags: ['Me', 'Member', 'Task', 'Comment', 'Project', 'Dashboard', 'Activity'] }),
    deleteAvatar: build.mutation<UserDTO, void>({ query: () => ({ url: '/auth/me/avatar', method: 'DELETE' }), transformResponse: unwrap, invalidatesTags: ['Me', 'Member', 'Task', 'Comment', 'Project', 'Dashboard', 'Activity'] }),
    // Workspaces
    getWorkspaces: build.query<WorkspaceDTO[], void>({ query: () => '/workspaces', transformResponse: unwrap, providesTags: ['Workspace'] }),
    createWorkspace: build.mutation<WorkspaceDTO, { name: string }>({ query: (body) => ({ url: '/workspaces', method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Workspace'] }),
    updateWorkspace: build.mutation<WorkspaceDTO, { id: string; name: string }>({ query: ({ id, ...body }) => ({ url: `/workspaces/${id}`, method: 'PATCH', body }), transformResponse: unwrap, invalidatesTags: ['Workspace'] }),
    deleteWorkspace: build.mutation<void, string>({ query: (id) => ({ url: `/workspaces/${id}`, method: 'DELETE' }), invalidatesTags: ['Workspace'] }),
    getMembers: build.query<MemberDTO[], string>({ query: (id) => `/workspaces/${id}/members`, transformResponse: unwrap, providesTags: ['Member'] }),
    updateMemberRole: build.mutation<MemberDTO, { workspaceId: string; memberId: string; role: string }>({ query: ({ workspaceId, memberId, role }) => ({ url: `/workspaces/${workspaceId}/members/${memberId}`, method: 'PATCH', body: { role } }), transformResponse: unwrap, invalidatesTags: ['Member', 'Workspace', 'Project', 'Dashboard'] }),
    removeMember: build.mutation<void, { workspaceId: string; memberId: string }>({ query: ({ workspaceId, memberId }) => ({ url: `/workspaces/${workspaceId}/members/${memberId}`, method: 'DELETE' }), invalidatesTags: ['Member', 'Invite', 'Workspace', 'Billing', 'Project', 'Dashboard'] }),
    createInvite: build.mutation<InviteDTO, { workspaceId: string; email: string; role: string }>({ query: ({ workspaceId, ...body }) => ({ url: `/workspaces/${workspaceId}/invites`, method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Member', 'Invite', 'Workspace', 'Billing'] }),
    getInvites: build.query<InviteDTO[], string>({ query: (id) => `/workspaces/${id}/invites`, transformResponse: unwrap, providesTags: ['Member', 'Invite'] }),
    deleteInvite: build.mutation<void, { workspaceId: string; inviteId: string }>({ query: ({ workspaceId, inviteId }) => ({ url: `/workspaces/${workspaceId}/invites/${inviteId}`, method: 'DELETE' }), invalidatesTags: ['Member', 'Invite', 'Workspace', 'Billing'] }),
    acceptInvite: build.mutation<WorkspaceDTO, { token: string }>({ query: (body) => ({ url: '/invites/accept', method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Workspace', 'Member', 'Invite', 'Billing', 'Dashboard', 'Project'] }),
    // In-app invite notification actions (dual-channel with the email link).
    acceptInviteNotification: build.mutation<WorkspaceDTO, string>({ query: (inviteId) => ({ url: `/invites/${inviteId}/accept`, method: 'POST' }), transformResponse: unwrap, invalidatesTags: ['Workspace', 'Member', 'Invite', 'Billing', 'Dashboard', 'Project', 'Notification'] }),
    declineInviteNotification: build.mutation<{ declined: boolean }, string>({ query: (inviteId) => ({ url: `/invites/${inviteId}/decline`, method: 'POST' }), transformResponse: unwrap, invalidatesTags: ['Invite', 'Notification'] }),
    // Projects
    getProjects: build.query<Paginated<ProjectDTO>, { workspaceId: string; search?: string; status?: string }>({ query: ({ workspaceId, ...params }) => ({ url: `/workspaces/${workspaceId}/projects`, params }), transformResponse: unwrapList, providesTags: ['Project'] }),
    createProject: build.mutation<ProjectDTO, { workspaceId: string; name: string; description?: string; color?: string; visibility?: 'public' | 'private'; memberIds?: string[]; dueDate?: string | null }>({ query: ({ workspaceId, ...body }) => ({ url: `/workspaces/${workspaceId}/projects`, method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Project', 'Dashboard', 'Billing'] }),
    getProject: build.query<ProjectDTO, string>({ query: (id) => `/projects/${id}`, transformResponse: unwrap, providesTags: ['Project'] }),
    updateProject: build.mutation<ProjectDTO, { id: string; name?: string; description?: string; color?: string; status?: string; visibility?: 'public' | 'private'; memberIds?: string[]; dueDate?: string | null }>({ query: ({ id, ...body }) => ({ url: `/projects/${id}`, method: 'PATCH', body }), transformResponse: unwrap, invalidatesTags: ['Project', 'Dashboard', 'Billing'] }),
    deleteProject: build.mutation<void, string>({ query: (id) => ({ url: `/projects/${id}`, method: 'DELETE' }), invalidatesTags: ['Project', 'Dashboard', 'Billing'] }),
    archiveProject: build.mutation<ProjectDTO, string>({ query: (id) => ({ url: `/projects/${id}/archive`, method: 'POST' }), transformResponse: unwrap, invalidatesTags: ['Project', 'Dashboard', 'Billing'] }),
    // Tasks
    getTasks: build.query<Paginated<TaskDTO>, { projectId: string; status?: string; assignee?: string; priority?: string; label?: string; search?: string }>({ query: ({ projectId, ...params }) => ({ url: `/projects/${projectId}/tasks`, params }), transformResponse: unwrapList, providesTags: ['Task'] }),
    createTask: build.mutation<TaskDTO, { projectId: string; title: string; description?: string; status?: TaskStatus; priority?: string; dueDate?: string | null; labels?: string[]; assigneeIds?: string[] }>({ query: ({ projectId, ...body }) => ({ url: `/projects/${projectId}/tasks`, method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Task', 'Project', 'Dashboard'] }),
    getTask: build.query<TaskDTO, string>({ query: (id) => `/tasks/${id}`, transformResponse: unwrap, providesTags: ['Task'] }),
    updateTask: build.mutation<TaskDTO, { id: string; [key: string]: unknown }>({ query: ({ id, ...body }) => ({ url: `/tasks/${id}`, method: 'PATCH', body }), transformResponse: unwrap, invalidatesTags: ['Task', 'Project', 'Dashboard'] }),
    deleteTask: build.mutation<void, string>({ query: (id) => ({ url: `/tasks/${id}`, method: 'DELETE' }), invalidatesTags: ['Task', 'Project', 'Dashboard'] }),
    moveTask: build.mutation<TaskDTO, { id: string; projectId: string; status: TaskStatus; position: number }>({
      query: ({ id, status, position }) => ({ url: `/tasks/${id}/move`, method: 'PATCH', body: { status, position } }), transformResponse: unwrap, invalidatesTags: ['Task', 'Project', 'Dashboard'],
      async onQueryStarted({ id, projectId, status, position }, { dispatch, queryFulfilled }) {
        const patch = dispatch(api.util.updateQueryData('getTasks', { projectId }, (draft) => {
          const t = draft.items.find((x) => x.id === id); if (t) { t.status = status; t.position = position; }
        }));
        try { await queryFulfilled; } catch { patch.undo(); }
      },
    }),
    toggleSubtask: build.mutation<TaskDTO, { taskId: string; subtaskId: string; done: boolean }>({ query: ({ taskId, subtaskId, done }) => ({ url: `/tasks/${taskId}/subtasks/${subtaskId}`, method: 'PATCH', body: { done } }), transformResponse: unwrap, invalidatesTags: ['Task', 'Project', 'Dashboard'] }),
    // Comments & attachments
    getComments: build.query<CommentDTO[], string>({ query: (taskId) => `/tasks/${taskId}/comments`, transformResponse: unwrap, providesTags: ['Comment'] }),
    addComment: build.mutation<CommentDTO, { taskId: string; body: string; mentionUserIds?: string[] }>({ query: ({ taskId, body, mentionUserIds }) => ({ url: `/tasks/${taskId}/comments`, method: 'POST', body: { body, mentionUserIds: mentionUserIds ?? [] } }), transformResponse: unwrap, invalidatesTags: ['Comment', 'Task', 'Activity'] }),
    deleteComment: build.mutation<void, { taskId: string; commentId: string }>({ query: ({ taskId, commentId }) => ({ url: `/tasks/${taskId}/comments/${commentId}`, method: 'DELETE' }), invalidatesTags: ['Comment', 'Task', 'Activity'] }),
    getAttachments: build.query<AttachmentDTO[], string>({ query: (taskId) => `/tasks/${taskId}/attachments`, transformResponse: unwrap, providesTags: ['Task'] }),
    uploadAttachment: build.mutation<AttachmentDTO, { taskId: string; file: File; onProgress?: (pct: number) => void }>({
      async queryFn({ taskId, file, onProgress }, queryApi) {
        const getToken = () => (queryApi.getState() as RootStateLike).auth.accessToken;
        let result = await xhrUpload(taskId, file, getToken(), onProgress);
        if ('error' in result && result.error.status === 401) {
          const refreshed = await refreshSessionOnce(queryApi, undefined);
          if (refreshed) result = await xhrUpload(taskId, file, refreshed.accessToken, onProgress);
        }
        return result;
      },
      invalidatesTags: ['Task', 'Activity'],
    }),
    deleteAttachment: build.mutation<void, string | { id: string; taskId?: string }>({
      query: (arg) => ({ url: `/attachments/${typeof arg === 'string' ? arg : arg.id}`, method: 'DELETE' }),
      invalidatesTags: ['Task', 'Activity'],
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        const id = typeof arg === 'string' ? arg : arg.id;
        const taskId = typeof arg === 'string' ? undefined : arg.taskId;
        if (!taskId) { try { await queryFulfilled; } catch { /* nothing optimistic to undo */ } return; }
        const patch = dispatch(api.util.updateQueryData('getAttachments', taskId, (draft) => {
          const idx = draft.findIndex((a) => a.id === id); if (idx >= 0) draft.splice(idx, 1);
        }));
        try { await queryFulfilled; } catch { patch.undo(); }
      },
    }),
    // Dashboard / analytics / search / activity
    getDashboard: build.query<DashboardDTO, string>({ query: (id) => `/workspaces/${id}/dashboard`, transformResponse: unwrap, providesTags: ['Dashboard', 'Activity'] }),
    getAnalytics: build.query<AnalyticsDTO, string>({ query: (id) => `/workspaces/${id}/analytics`, transformResponse: unwrap, providesTags: ['Dashboard'] }),
    searchWorkspace: build.query<SearchDTO, { workspaceId: string; q: string }>({ query: ({ workspaceId, q }) => ({ url: `/workspaces/${workspaceId}/search`, params: { q } }), transformResponse: unwrap, providesTags: ['Task', 'Project', 'Member'] }),
    getWorkspaceActivity: build.query<Paginated<ActivityDTO>, string | { workspaceId: string; page?: number; limit?: number; projectId?: string; actorId?: string; action?: string }>({
      query: (arg) => typeof arg === 'string' ? `/workspaces/${arg}/activity` : { url: `/workspaces/${arg.workspaceId}/activity`, params: { page: arg.page, limit: arg.limit, projectId: arg.projectId, actorId: arg.actorId, action: arg.action } },
      transformResponse: unwrapList, providesTags: ['Activity'],
    }),
    getProjectActivity: build.query<Paginated<ActivityDTO>, string | { projectId: string; page?: number; limit?: number; actorId?: string; action?: string }>({
      query: (arg) => typeof arg === 'string' ? `/projects/${arg}/activity` : { url: `/projects/${arg.projectId}/activity`, params: { page: arg.page, limit: arg.limit, actorId: arg.actorId, action: arg.action } },
      transformResponse: unwrapList, providesTags: ['Activity'],
    }),
    // Billing
    getBilling: build.query<BillingDTO, string>({ query: (id) => `/workspaces/${id}/billing`, transformResponse: unwrap, providesTags: ['Billing'] }),
    createBillingCheckout: build.mutation<BillingCheckoutDTO, { workspaceId: string; plan: 'pro' }>({ query: ({ workspaceId, plan }) => ({ url: `/workspaces/${workspaceId}/billing/checkout`, method: 'POST', body: { plan } }), transformResponse: unwrap }),
    verifyBillingPayment: build.mutation<BillingDTO, { workspaceId: string; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }>({ query: ({ workspaceId, ...body }) => ({ url: `/workspaces/${workspaceId}/billing/verify`, method: 'POST', body }), transformResponse: unwrap, invalidatesTags: ['Billing', 'Workspace'] }),
    addBillingSeats: build.mutation<BillingCheckoutDTO, { workspaceId: string; count: number }>({ query: ({ workspaceId, count }) => ({ url: `/workspaces/${workspaceId}/billing/seats`, method: 'POST', body: { count } }), transformResponse: unwrap }),
    cancelBilling: build.mutation<BillingDTO, string>({ query: (id) => ({ url: `/workspaces/${id}/billing/cancel`, method: 'POST' }), transformResponse: unwrap, invalidatesTags: ['Billing', 'Workspace'] }),
    // Notifications
    getNotifications: build.query<Paginated<NotificationDTO>, void>({ query: () => '/notifications', transformResponse: unwrapList, providesTags: ['Notification'] }),
    markNotificationRead: build.mutation<void, string>({ query: (id) => ({ url: `/notifications/${id}/read`, method: 'PATCH' }), invalidatesTags: ['Notification'] }),
    markAllNotificationsRead: build.mutation<void, void>({ query: () => ({ url: '/notifications/read-all', method: 'POST' }), invalidatesTags: ['Notification'] }),
    getUnreadCount: build.query<{ count: number }, void>({ query: () => '/notifications/unread-count', transformResponse: unwrap, providesTags: ['Notification'] }),
  }),
});

export const {
  useRegisterMutation, useVerifyOtpMutation, useResendOtpMutation, useLoginMutation, useRefreshMutation, useLogoutMutation, useForgotPasswordMutation,
  useResetPasswordMutation, useVerifyEmailMutation, useGetMeQuery, useUpdateMeMutation, useUploadAvatarMutation, useDeleteAvatarMutation,
  useGetWorkspacesQuery, useCreateWorkspaceMutation, useUpdateWorkspaceMutation, useDeleteWorkspaceMutation,
  useGetMembersQuery, useUpdateMemberRoleMutation, useRemoveMemberMutation, useCreateInviteMutation,
  useGetInvitesQuery, useDeleteInviteMutation, useAcceptInviteMutation, useAcceptInviteNotificationMutation, useDeclineInviteNotificationMutation,
  useGetProjectsQuery, useCreateProjectMutation, useGetProjectQuery, useUpdateProjectMutation,
  useDeleteProjectMutation, useArchiveProjectMutation,
  useGetTasksQuery, useCreateTaskMutation, useGetTaskQuery, useUpdateTaskMutation, useDeleteTaskMutation,
  useMoveTaskMutation, useToggleSubtaskMutation,
  useGetCommentsQuery, useAddCommentMutation, useDeleteCommentMutation, useGetAttachmentsQuery, useUploadAttachmentMutation, useDeleteAttachmentMutation,
  useGetDashboardQuery, useGetAnalyticsQuery, useSearchWorkspaceQuery, useGetWorkspaceActivityQuery, useGetProjectActivityQuery,
  useGetBillingQuery, useCreateBillingCheckoutMutation, useVerifyBillingPaymentMutation, useCancelBillingMutation, useAddBillingSeatsMutation,
  useGetNotificationsQuery, useMarkNotificationReadMutation, useMarkAllNotificationsReadMutation, useGetUnreadCountQuery,
} = api;
