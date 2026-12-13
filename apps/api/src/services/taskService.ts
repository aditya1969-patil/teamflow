import { Types } from 'mongoose';
import { Task } from '../models/Task.js';
import { Project } from '../models/Project.js';
import { Comment } from '../models/Comment.js';
import { Attachment } from '../models/Attachment.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { notFound, forbidden, badRequest } from '../utils/errors.js';
import { taskDTO } from './mappers.js';
import { resolveProjectMembership, isProjectMember, canAccessProject, getProjectMemberIds, assertWorkspaceMembers, assertProjectActive } from './projectService.js';
import { logActivity, notifyUsers } from './activityService.js';
import { deleteFile } from '../drivers/storage.js';
import { POSITION_GAP, canManage } from '../utils/helpers.js';
import { emitToProjectAudience } from '../sockets/index.js';
import { SOCKET_EVENTS } from '@teamflow/shared';
import type { CreateTaskInput, UpdateTaskInput, TaskStatus, Role } from '@teamflow/shared';

export async function taskWithCounts(task: { _id: Types.ObjectId }) {
  const populated = await Task.findById(task._id)
    .populate('assignees', 'name email avatarUrl')
    .populate('completedBy', 'name')
    .populate('completionHistory.by', 'name');
  const [commentCount, attachmentCount] = await Promise.all([
    Comment.countDocuments({ task: task._id }), Attachment.countDocuments({ task: task._id }),
  ]);
  return taskDTO(populated as never, { commentCount, attachmentCount });
}

/**
 * Resolve task -> project -> workspace membership chain. Never trust a bare
 * task id. Model C: Members may open tasks in public projects; private
 * projects additionally require project membership.
 */
export async function resolveTaskMembership(taskId: string, userId: string) {
  const task = await Task.findById(taskId);
  if (!task) throw notFound('Task not found');
  const membership = await WorkspaceMember.findOne({ workspace: task.workspace, user: userId });
  if (!membership) throw forbidden('You are not a member of this task workspace');
  const role = membership.role as Role;
  const project = await Project.findById(task.project);
  if (!project) throw notFound('Project not found');
  const member = isProjectMember(project as never, userId);
  if (!canAccessProject(project as never, userId, role)) throw forbidden('You do not have access to this project');
  return { task, project, membership, workspaceId: String(task.workspace), role, isProjectMember: member };
}

/** IMP-4: task editors are Admin+, the creator, or an assignee. */
export function canEditTask(task: { createdBy?: unknown; assignees?: unknown[] }, userId: string, role: Role): boolean {
  if (role === 'viewer') return false; // viewers are read-only (view + comment)
  if (canManage(role, 'admin')) return true;
  if (String(task.createdBy) === userId) return true;
  return ((task.assignees as unknown[]) ?? []).map(String).includes(userId);
}

function assertCanEditTask(task: { createdBy?: unknown; assignees?: unknown[] }, userId: string, role: Role) {
  if (!canEditTask(task, userId, role)) throw forbidden('You can only edit tasks assigned to you');
}

/*
 * Due-date rule (server-side, UTC calendar days): a NEW due date may not be
 * in the past. Editing other fields of a legacy task whose stored due date
 * is already past stays allowed — only changing it to a (different) past
 * date is rejected.
 */
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
export function assertDueDateAllowed(dueDate: Date | null | undefined, existing?: Date | null): void {
  if (dueDate === undefined || dueDate === null) return;
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) throw badRequest('Invalid due date — send an ISO date string (e.g. 2026-12-31)');
  if (existing && utcDay(new Date(existing)) === utcDay(d)) return; // unchanged legacy date
  if (utcDay(d) < utcDay(new Date())) throw badRequest('Due date cannot be in the past');
}

/*
 * Done transitions stamp completedBy/At AND append to completionHistory.
 * Reordering inside Done is not a transition (no stamp, no history entry).
 * Returns the transition kind so callers can log task.completed/reopened.
 */
export function applyStatusTransition(
  task: { status?: unknown; completedAt?: unknown; completedBy?: unknown; completionHistory?: unknown },
  nextStatus: TaskStatus, userId: string,
): 'completed' | 'reopened' | null {
  const prev = task.status as string;
  if (nextStatus === prev) return null;
  const history = (task.completionHistory as { push: (e: unknown) => void } | undefined);
  if (nextStatus === 'done') {
    task.completedAt = new Date();
    task.completedBy = new Types.ObjectId(userId);
    history?.push({ action: 'completed', by: new Types.ObjectId(userId), at: new Date() });
    return 'completed';
  }
  if (prev === 'done') {
    task.completedAt = null;
    task.completedBy = null;
    history?.push({ action: 'reopened', by: new Types.ObjectId(userId), at: new Date() });
    return 'reopened';
  }
  return null;
}


/**
 * Assignees must be PROJECT members (IMP-4), not merely workspace members:
 * a Member assigned to a project they cannot see would get notifications for
 * invisible work. The picker's "Add to project" step is what makes an
 * assignment legal. On update only newly added assignees are checked, so a
 * legacy task keeps its existing assignees while other fields are edited.
 */
export function assertProjectMemberAssignees(
  project: { members?: unknown[]; createdBy?: unknown },
  assigneeIds: string[],
): void {
  const memberIds = new Set(getProjectMemberIds(project));
  if (assigneeIds.some((id) => !memberIds.has(id))) {
    throw badRequest('Assignees must be project members — add them to the project first');
  }
}

/** Viewers are read-only and free — they can never be assigned work. */
export async function assertAssigneesNotViewers(workspaceId: string, assigneeIds: string[]): Promise<void> {
  if (!assigneeIds.length) return;
  const viewer = await WorkspaceMember.findOne({ workspace: workspaceId, user: { $in: assigneeIds }, role: 'viewer' });
  if (viewer) throw badRequest('Viewers cannot be assigned tasks — change their role to Member first (uses a paid seat on Pro)');
}

async function nextPosition(projectId: string, status: TaskStatus): Promise<number> {
  const last = await Task.findOne({ project: projectId, status }).sort({ position: -1 });
  return last ? (last.position as number) + POSITION_GAP : POSITION_GAP;
}

export async function listTasks(projectId: string, userId: string, query: Record<string, string | undefined>) {
  const { workspaceId } = await resolveProjectMembership(projectId, userId);
  const filter: Record<string, unknown> = { project: projectId, workspace: workspaceId };
  if (query.status) filter.status = query.status === 'in-review' ? 'review' : query.status;
  if (query.assignee) filter.assignees = query.assignee;
  if (query.priority) filter.priority = query.priority;
  if (query.label) filter.labels = query.label;
  if (query.search) {
    // Substring search, not Mongo $text: $text ORs tokens, so an exact
    // full-title search matched every task sharing any word and did not
    // narrow the board. Escape regex metacharacters from user input.
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = { $regex: escaped, $options: 'i' };
    filter.$or = [{ title: regex }, { description: regex }, { labels: regex }];
  }
  const tasks = await Task.find(filter)
    .populate('assignees', 'name email avatarUrl')
    .populate('completedBy', 'name')
    .populate('completionHistory.by', 'name')
    .sort({ status: 1, position: 1, createdAt: 1 });
  const out = [];
  for (const t of tasks) {
    const [commentCount, attachmentCount] = await Promise.all([Comment.countDocuments({ task: t._id }), Attachment.countDocuments({ task: t._id })]);
    out.push(taskDTO(t as never, { commentCount, attachmentCount }));
  }
  return out;
}

export async function createTask(projectId: string, userId: string, input: CreateTaskInput) {
  const { workspaceId, project, role } = await resolveProjectMembership(projectId, userId);
  // IMP-4: task creation is Admin+ (manager-driven model).
  if (!canManage(role, 'admin')) throw forbidden('Only admins and owners can create tasks');
  assertProjectActive(project as never);
  const status = input.status ?? 'todo';
  // IMP-3: Done is a transition, not a creation state.
  if (status === 'done') throw badRequest('Tasks cannot be created directly in Done. Create the task first, then move it to Done.');
  assertDueDateAllowed(input.dueDate);
  await assertWorkspaceMembers(workspaceId, input.assigneeIds ?? [], 'Assignees');
  assertProjectMemberAssignees(project as never, input.assigneeIds ?? []);
  await assertAssigneesNotViewers(workspaceId, input.assigneeIds ?? []);
  const task = await Task.create({
    workspace: workspaceId, project: projectId, title: input.title, description: input.description ?? '',
    status, priority: input.priority ?? 'medium', position: await nextPosition(projectId, status),
    labels: input.labels ?? [], dueDate: input.dueDate ?? null, assignees: input.assigneeIds ?? [],
    subtasks: input.subtasks ?? [], createdBy: userId, completedAt: null, completedBy: null,
  });
  const dto = await taskWithCounts(task as never);
  await logActivity({ workspaceId, projectId, taskId: String(task._id), actorId: userId, action: 'task.created', message: `Created task "${task.title}" in ${project.name}` });
  if (dto.assigneeIds.length) {
    await notifyUsers(dto.assigneeIds, { workspaceId, type: 'task_assigned', title: 'You were assigned a task', body: task.title, link: `/app/projects/${projectId}?task=${dto.id}`, excludeUserId: userId, metadata: { taskId: dto.id, projectId } });
  }
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.TASK_CREATED, { task: dto });
  return dto;
}

export async function getTask(taskId: string, userId: string) {
  const { task } = await resolveTaskMembership(taskId, userId);
  return taskWithCounts(task as never);
}

export async function updateTask(taskId: string, userId: string, input: UpdateTaskInput) {
  const { task, project, workspaceId, role } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  assertCanEditTask(task as never, userId, role);
  const prevAssignees = (task.assignees as unknown[]).map(String);
  if (input.assigneeIds !== undefined) {
    await assertWorkspaceMembers(workspaceId, input.assigneeIds, 'Assignees');
    assertProjectMemberAssignees(project as never, input.assigneeIds.filter((id) => !prevAssignees.includes(id)));
    await assertAssigneesNotViewers(workspaceId, input.assigneeIds.filter((id) => !prevAssignees.includes(id)));
    // Reassignment is Admin+ or the task creator only (IMP-4).
    const changed = [...new Set(input.assigneeIds)].sort().join(',') !== [...prevAssignees].sort().join(',');
    if (changed && !canManage(role, 'admin') && String(task.createdBy) !== userId) {
      throw forbidden('Only admins or the task creator can change assignees');
    }
  }
  if (input.title !== undefined) task.title = input.title;
  if (input.description !== undefined) task.description = input.description;
  if (input.priority !== undefined) task.priority = input.priority;
  if (input.labels !== undefined) task.labels = input.labels as never;
  if (input.dueDate !== undefined) {
    assertDueDateAllowed(input.dueDate, task.dueDate as Date | null);
    task.dueDate = input.dueDate;
  }
  if (input.assigneeIds !== undefined) task.assignees = input.assigneeIds as never;
  if (input.subtasks !== undefined) task.subtasks = input.subtasks as never;
  if (input.position !== undefined) task.position = input.position;
  let transition: 'completed' | 'reopened' | null = null;
  if (input.status !== undefined && input.status !== task.status) {
    // IMP-3/D2: any editor (assignee/creator/Admin+) may complete; stamp who.
    transition = applyStatusTransition(task as never, input.status, userId);
    task.status = input.status;
    if (input.position === undefined) task.position = await nextPosition(String(task.project), input.status);
  }
  await task.save();
  const dto = await taskWithCounts(task as never);
  if (transition === 'completed') {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.completed', message: `Completed task "${task.title}"` });
  } else if (transition === 'reopened') {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.reopened', message: `Reopened task "${task.title}"` });
  } else {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.updated', message: `Updated task "${task.title}"` });
  }
  const newAssignees = dto.assigneeIds.filter((a) => !prevAssignees.includes(a));
  if (newAssignees.length) await notifyUsers(newAssignees, { workspaceId, type: 'task_assigned', title: 'You were assigned a task', body: task.title, link: `/app/projects/${String(task.project)}?task=${taskId}`, excludeUserId: userId, metadata: { taskId, projectId: String(task.project) } });
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.TASK_UPDATED, { task: dto });
  return dto;
}

/*
 * Move semantics: client sends target status + desired position (computed
 * from neighbours in the UI). The service treats `position` as authoritative
 * but guards precision: if another task in the column is within 1e-6, the
 * whole column is reindexed to 1000-step positions preserving order.
 */
export async function moveTask(taskId: string, userId: string, status: TaskStatus, position: number) {
  const { task, project, workspaceId, role } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  assertCanEditTask(task as never, userId, role);
  // Stamp completion only on the transition into Done; reordering inside
  // Done keeps the original completer/date. Leaving Done reopens the task.
  const transition = applyStatusTransition(task as never, status, userId);
  task.status = status;
  task.position = position;
  await task.save();

  const column = await Task.find({ project: task.project, status, _id: { $ne: task._id } }).sort({ position: 1 });
  const clash = column.some((t) => Math.abs((t.position as number) - position) < 1e-6);
  if (clash) {
    const all = await Task.find({ project: task.project, status }).sort({ position: 1, createdAt: 1 });
    for (let i = 0; i < all.length; i++) {
      all[i]!.position = (i + 1) * POSITION_GAP;
      await all[i]!.save();
    }
  }
  const dto = await taskWithCounts(task as never);
  if (transition === 'completed') {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.completed', message: `Completed task "${task.title}"` });
  } else if (transition === 'reopened') {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.reopened', message: `Reopened task "${task.title}"` });
  } else {
    await logActivity({ workspaceId, projectId: String(task.project), taskId, actorId: userId, action: 'task.moved', message: `Moved "${task.title}" to ${status}` });
  }
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.TASK_MOVED, { task: dto });
  return dto;
}

export async function deleteTask(taskId: string, userId: string) {
  const { task, project, role, workspaceId } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  const isCreator = String(task.createdBy) === userId;
  if (!isCreator && !canManage(role, 'admin')) throw forbidden('Only the task creator or an admin can delete this task');
  const projectId = String(task.project);
  const attachments = await Attachment.find({ task: taskId }).select('storageKey storageResourceType');
  for (const att of attachments) await deleteFile(att.storageKey, att.storageResourceType);
  await Promise.all([Comment.deleteMany({ task: taskId }), Attachment.deleteMany({ task: taskId })]);
  await task.deleteOne();
  await logActivity({ workspaceId, projectId, taskId, actorId: userId, action: 'task.deleted', message: `Deleted task "${task.title}"`, visibility: 'audit' });
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.TASK_DELETED, { taskId, projectId, workspaceId, task: { id: taskId, projectId, workspaceId } });
}

export async function updateSubtask(taskId: string, userId: string, subtaskId: string, done: boolean) {
  const { task, project, workspaceId, role } = await resolveTaskMembership(taskId, userId);
  assertProjectActive(project as never);
  assertCanEditTask(task as never, userId, role);
  const sub = (task.subtasks as unknown as { _id: unknown; done: boolean }[]).find((s) => String(s._id) === subtaskId);
  if (!sub) throw notFound('Subtask not found');
  sub.done = done;
  await task.save();
  const dto = await taskWithCounts(task as never);
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.TASK_UPDATED, { task: dto });
  return dto;
}
