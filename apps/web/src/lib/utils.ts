import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { toast } from 'sonner';
import type { ActivityDTO, MemberDTO, NotificationDTO, ProjectDTO, ProjectMemberDTO, Role, TaskDTO } from './types';

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export function initials(name: string) { return name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }

/* ---------- API error helpers ---------- */
interface ApiErrorShape {
  status?: number | string;
  data?: {
    error?: { message?: string; code?: string; details?: Record<string, unknown> };
    code?: string;
    details?: Record<string, unknown>;
    retryAfterSec?: number;
  };
  error?: string;
}
export function apiErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const e = err as ApiErrorShape | undefined;
  return e?.data?.error?.message ?? fallback;
}
export function apiErrorCode(err: unknown): string | undefined {
  const e = err as ApiErrorShape | undefined;
  return e?.data?.error?.code ?? e?.data?.code;
}
export function apiErrorStatus(err: unknown): number | undefined {
  const s = (err as ApiErrorShape | undefined)?.status;
  return typeof s === 'number' ? s : undefined;
}
/** Seconds to wait before retrying (OTP resend cooldown), when the API reports it. */
export function apiRetryAfterSec(err: unknown): number | undefined {
  const e = err as ApiErrorShape | undefined;
  const candidates = [e?.data?.error?.details?.retryAfterSec, e?.data?.details?.retryAfterSec, e?.data?.retryAfterSec];
  for (const c of candidates) if (typeof c === 'number' && c > 0) return Math.ceil(c);
  return undefined;
}
export function isPlanLimitError(err: unknown): boolean {
  return apiErrorCode(err) === 'PLAN_LIMIT' || apiErrorStatus(err) === 402;
}
/**
 * Toast an API error. Plan-limit errors (402 PLAN_LIMIT) get an upgrade
 * action that deep-links to the billing page when a navigate fn is given.
 */
export function toastApiError(err: unknown, navigate?: (path: string) => void, fallback?: string): void {
  const message = apiErrorMessage(err, fallback);
  if (isPlanLimitError(err) && navigate) {
    toast.error(message, {
      description: 'Upgrade your workspace plan to raise this limit.',
      duration: 8000,
      action: { label: 'Upgrade', onClick: () => navigate('/app/billing') },
    });
    return;
  }
  toast.error(message);
}

/* ---------- permission helpers (IMP-4 v2, mirrors API rules) ---------- */
export function isAdminRole(role?: Role | string | null): boolean { return role === 'owner' || role === 'admin'; }
export function createdById(task: Pick<TaskDTO, 'createdBy'>): string | null {
  if (!task.createdBy) return null;
  return typeof task.createdBy === 'string' ? task.createdBy : task.createdBy.id;
}
export function canEditTask(task: TaskDTO, userId: string | null | undefined, role?: Role | string | null): boolean {
  if (role === 'viewer') return false; // viewers are read-only (view + comment)
  if (isAdminRole(role)) return true;
  if (!userId) return false;
  return createdById(task) === userId || task.assignees.some((a) => a.id === userId) || (task.assigneeIds ?? []).includes(userId);
}
export function canDeleteTask(task: TaskDTO, userId: string | null | undefined, role?: Role | string | null): boolean {
  if (role === 'viewer') return false;
  if (isAdminRole(role)) return true;
  return !!userId && createdById(task) === userId;
}
export function canReassignTask(task: TaskDTO, userId: string | null | undefined, role?: Role | string | null): boolean {
  return canDeleteTask(task, userId, role);
}
export function incompleteSubtaskCount(task: Pick<TaskDTO, 'subtasks'>): number {
  return task.subtasks.filter((s) => !s.done).length;
}

/* ---------- due-date helpers ---------- */
/** Today as a local yyyy-mm-dd string (the value format of <input type="date">). */
export function todayDateString(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
/**
 * Earliest selectable due date. New tasks cannot be due in the past; when
 * editing a task whose existing due date is already past, that date stays
 * the minimum so the unchanged value remains valid.
 */
export function dueDateMin(existingDueDate?: string | null): string {
  const today = todayDateString();
  const existing = existingDueDate ? existingDueDate.slice(0, 10) : '';
  return existing && existing < today ? existing : today;
}
/** Returns an error message when `value` is not a valid, allowed due date. Empty is allowed (no due date). */
export function validateDueDate(value: string, min: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Enter a valid due date.';
  // Reject overflow dates the parser would roll over (e.g. 2026-02-31).
  const [y, m, d] = value.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
    return 'Enter a valid due date.';
  }
  if (value < min) return 'Due date cannot be in the past.';
  return null;
}

/* ---------- member helpers (API returns both flat fields and a nested user) ---------- */
export function memberUserId(m: MemberDTO): string { return m.user?.id ?? m.userId ?? m.id; }
export function memberName(m: MemberDTO): string { return m.user?.name ?? m.name ?? ''; }
export function memberEmail(m: MemberDTO): string { return m.user?.email ?? m.email ?? ''; }
export function memberAvatarUrl(m: MemberDTO): string | null | undefined { return m.user?.avatarUrl ?? m.avatarUrl; }

/**
 * Project members for pickers/mentions. ProjectDTO.members decides who is in
 * the project, but its name/email/avatar fields can come back blank; merge in
 * the workspace member list by id so names always show and search matches
 * name + email. Falls back to filtering workspace members by memberIds, then
 * to the whole workspace list.
 */
export function projectMemberOptions(project: ProjectDTO | null | undefined, workspaceMembers: MemberDTO[] | undefined): ProjectMemberDTO[] {
  const workspaceById = new Map<string, ProjectMemberDTO>();
  for (const m of workspaceMembers ?? []) {
    workspaceById.set(memberUserId(m), { id: memberUserId(m), name: memberName(m), email: memberEmail(m), avatarUrl: memberAvatarUrl(m) ?? null, joinedAt: m.joinedAt });
  }
  const fillBlanks = (p: ProjectMemberDTO): ProjectMemberDTO => {
    const w = workspaceById.get(p.id);
    if (!w) return p;
    return {
      id: p.id,
      name: p.name?.trim() ? p.name : w.name,
      email: p.email?.trim() ? p.email : w.email,
      avatarUrl: p.avatarUrl ?? w.avatarUrl ?? null,
      joinedAt: p.joinedAt ?? w.joinedAt,
    };
  };
  if (project?.members && project.members.length > 0) return project.members.map(fillBlanks);
  const all = Array.from(workspaceById.values());
  if (project?.memberIds && project.memberIds.length > 0) {
    const ids = new Set(project.memberIds);
    const filtered = all.filter((m) => ids.has(m.id));
    if (filtered.length > 0) return filtered;
  }
  return all;
}

export interface AssigneeOption extends ProjectMemberDTO { inProject: boolean }

/**
 * Assignee picker options: EVERY workspace member is searchable by name/email
 * (a workspace member missing from the project must not look like they do not
 * exist). Project members come first and are selectable; workspace members not
 * in the project are flagged `inProject: false` so the UI can badge them and
 * offer "Add to project" (Admin+) — assignment itself stays project-scoped.
 */
export function assigneePickerOptions(project: ProjectDTO | null | undefined, workspaceMembers: MemberDTO[] | undefined): AssigneeOption[] {
  // Only trust project membership when the project actually loaded; while it
  // is loading everyone shows as "not in project" rather than selectable.
  const projectLoaded = !!project && ((project.members?.length ?? 0) > 0 || (project.memberIds?.length ?? 0) > 0);
  const inProject = projectLoaded ? projectMemberOptions(project, workspaceMembers) : [];
  const inProjectIds = new Set(inProject.map((m) => m.id));
  const rest: AssigneeOption[] = [];
  for (const m of workspaceMembers ?? []) {
    const id = memberUserId(m);
    if (inProjectIds.has(id)) continue;
    rest.push({ id, name: memberName(m), email: memberEmail(m), avatarUrl: memberAvatarUrl(m) ?? null, joinedAt: m.joinedAt, inProject: false });
  }
  return [...inProject.map((m) => ({ ...m, inProject: true })), ...rest];
}

/* ---------- deep links (BUG-2) ---------- */
export function taskDeepLink(projectId: string, taskId: string): string {
  return `/app/projects/${projectId}?task=${taskId}`;
}
export function notificationTarget(n: NotificationDTO): string | null {
  const meta = (n.metadata ?? {}) as Record<string, unknown>;
  const metaTask = typeof meta.taskId === 'string' ? meta.taskId : undefined;
  const metaProject = typeof meta.projectId === 'string' ? meta.projectId : undefined;
  const taskId = metaTask ?? n.taskId;
  const projectId = metaProject ?? n.projectId;
  if (taskId && projectId) return taskDeepLink(projectId, taskId);
  const link = n.link ?? undefined;
  if (link) {
    const m = link.match(/\/projects\/([^/?#]+)/);
    const t = link.match(/[?&]task=([^&#]+)/);
    if (m && t) return taskDeepLink(m[1], decodeURIComponent(t[1]));
    if (m && taskId) return taskDeepLink(m[1], taskId);
    if (link.startsWith('/projects/')) return `/app${link}`;
    if (link.startsWith('/app/')) return link;
    if (m) return `/app/projects/${m[1]}`;
  }
  if (projectId) return `/app/projects/${projectId}`;
  return null;
}
export function activityTarget(a: ActivityDTO): string | null {
  if (a.taskId && a.projectId) return taskDeepLink(a.projectId, a.taskId);
  if (a.projectId) return `/app/projects/${a.projectId}`;
  return null;
}
