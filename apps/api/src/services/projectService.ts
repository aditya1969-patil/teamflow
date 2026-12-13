import mongoose from 'mongoose';
import { Project } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { Comment } from '../models/Comment.js';
import { Attachment } from '../models/Attachment.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { User } from '../models/User.js';
import { assertProjectLimit } from './billingService.js';
import { notFound, forbidden, badRequest } from '../utils/errors.js';
import { projectDTO } from './mappers.js';
import { logActivity } from './activityService.js';
import { emitToWorkspace, emitToProjectAudience } from '../sockets/index.js';
import { deleteFile } from '../drivers/storage.js';
import { SOCKET_EVENTS, type CreateProjectInput, type UpdateProjectInput, type Role } from '@teamflow/shared';
import { canManage } from '../utils/helpers.js';

/** Project member ids = members array ∪ creator (creator always counts). */
export function getProjectMemberIds(project: { members?: unknown[]; createdBy?: unknown }): string[] {
  const ids = new Set<string>(((project.members as unknown[]) ?? []).map((m) => String((m as { _id?: unknown })?._id ?? m)));
  if (project.createdBy) ids.add(String((project.createdBy as { _id?: unknown })?._id ?? project.createdBy));
  return [...ids];
}

export function isProjectMember(project: { members?: unknown[]; createdBy?: unknown }, userId: string): boolean {
  return getProjectMemberIds(project).includes(userId);
}

/** Model C: legacy projects without a visibility field are public. */
export function isPublicProject(project: { visibility?: unknown }): boolean {
  return project.visibility !== 'private';
}

/**
 * Model C access rule: Owner/Admin see everything; a Member sees public
 * projects plus private projects they belong to.
 */
export function canAccessProject(
  project: { visibility?: unknown; members?: unknown[]; createdBy?: unknown },
  userId: string,
  role: Role,
): boolean {
  return canManage(role, 'admin') || isPublicProject(project) || isProjectMember(project, userId);
}

/** Mongo filter matching the projects a Member may see (Model C). */
export function visibleProjectFilter(userId: string): Record<string, unknown> {
  return { $or: [{ visibility: { $ne: 'private' } }, { members: userId }, { createdBy: userId }] };
}

/** Ids of projects a workspace Member may see: public + their private ones. */
export async function getVisibleProjectIds(workspaceId: string, userId: string): Promise<string[]> {
  const projects = await Project.find({ workspace: workspaceId, ...visibleProjectFilter(userId) }).select('_id');
  return projects.map((p) => String(p._id));
}

/** BUG-11: every referenced user id must belong to the workspace. */
export async function assertWorkspaceMembers(workspaceId: string, userIds: string[], label: string): Promise<void> {
  const unique = [...new Set(userIds)];
  if (!unique.length) return;
  if (unique.some((u) => !mongoose.isValidObjectId(u))) throw badRequest(`${label} must be workspace members`);
  const found = await WorkspaceMember.find({ workspace: workspaceId, user: { $in: unique } }).select('user');
  if (found.length !== unique.length) throw badRequest(`${label} must be workspace members`);
}

/** Archived projects are read-only (IMP-2). */
export function assertProjectActive(project: { status?: unknown }): void {
  if (project.status === 'archived') throw forbidden('This project is archived');
}

/*
 * Tenant scoping chain: a project id alone is never trusted. resolveProject()
 * loads the project and verifies workspace membership. Model C visibility:
 * public projects are open to every workspace member (view + comment; task
 * creation/edit rules are enforced separately), private projects only to
 * project members + Owner/Admin (direct URL = no-access, no data leaked).
 */
export async function resolveProjectMembership(projectId: string, userId: string) {
  const project = await Project.findById(projectId);
  if (!project) throw notFound('Project not found');
  const membership = await WorkspaceMember.findOne({ workspace: project.workspace, user: userId });
  if (!membership) throw forbidden('You are not a member of this project workspace');
  const role = membership.role as Role;
  const member = isProjectMember(project as never, userId);
  if (!canAccessProject(project as never, userId, role)) throw forbidden('You do not have access to this project');
  return { project, membership, workspaceId: String(project.workspace), role, isProjectMember: member };
}

async function countsFor(projectId: string) {
  const [total, done] = await Promise.all([Task.countDocuments({ project: projectId }), Task.countDocuments({ project: projectId, status: 'done' })]);
  return { total, done };
}

type PlainProject = Record<string, unknown> & { members?: unknown[]; createdBy?: unknown };
const hasIdentity = (v: unknown): v is { _id: unknown; name: string; email: string } =>
  !!v && typeof v === 'object' && 'name' in v && Boolean((v as { name?: unknown }).name) && Boolean((v as { email?: unknown }).email);

/*
 * Assignee DTO guarantee: every member (and the creator) in a project DTO
 * carries a real name/email/avatar. Populate covers the normal path; this
 * batch lookup repairs legacy/unpopulated docs (creator missing from the
 * members array, members stored as bare ids) with ONE users query per page.
 * Returns plain objects so DTO mapping never mutates Mongoose docs.
 */
export async function hydrateProjectMembers<T extends { toObject?: () => PlainProject }>(projects: T[]): Promise<PlainProject[]> {
  const plains = projects.map((p) => (typeof p.toObject === 'function' ? p.toObject() : p) as PlainProject);
  const missing = new Set<string>();
  for (const p of plains) {
    for (const m of p.members ?? []) if (!hasIdentity(m)) missing.add(String((m as { _id?: unknown })?._id ?? m));
    if (p.createdBy && !hasIdentity(p.createdBy)) missing.add(String((p.createdBy as { _id?: unknown })?._id ?? p.createdBy));
  }
  const validIds = [...missing].filter((id) => mongoose.isValidObjectId(id));
  if (!validIds.length) return plains;
  const users = await User.find({ _id: { $in: validIds } }).select('name email avatarUrl');
  const byId = new Map(users.map((u) => [String(u._id), { _id: u._id, name: u.name, email: u.email, avatarUrl: u.avatarUrl ?? null }]));
  for (const p of plains) {
    p.members = (p.members ?? []).map((m) => (hasIdentity(m) ? m : byId.get(String((m as { _id?: unknown })?._id ?? m)) ?? m));
    if (p.createdBy && !hasIdentity(p.createdBy)) {
      p.createdBy = byId.get(String((p.createdBy as { _id?: unknown })?._id ?? p.createdBy)) ?? p.createdBy;
    }
  }
  return plains;
}

async function populatedDTO(projectId: string, counts?: { total: number; done: number }) {
  const populated = await Project.findById(projectId)
    .populate('members', 'name email avatarUrl')
    .populate('createdBy', 'name email avatarUrl');
  const [plain] = await hydrateProjectMembers(populated ? [populated] : []);
  return projectDTO(plain as never, counts ?? await countsFor(projectId));
}

export async function createProject(workspaceId: string, userId: string, role: Role, input: CreateProjectInput) {
  if (!canManage(role, 'admin')) throw forbidden('Only admins and owners can create projects');
  await assertWorkspaceMembers(workspaceId, input.memberIds ?? [], 'Project members');
  await assertProjectLimit(workspaceId);
  const members = [...new Set([userId, ...(input.memberIds ?? [])])];
  const now = new Date();
  const project = await Project.create({
    workspace: workspaceId, name: input.name, description: input.description ?? '', color: input.color ?? '#6366f1',
    visibility: input.visibility ?? 'public',
    dueDate: input.dueDate ?? null, members, createdBy: userId, status: 'active',
    memberJoinedAt: members.map((user) => ({ user, joinedAt: now })),
  });
  await logActivity({ workspaceId, projectId: String(project._id), actorId: userId, action: 'project.created', message: `Created project "${project.name}"` });
  const dto = await populatedDTO(String(project._id), { total: 0, done: 0 });
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.PROJECT_CREATED, { workspaceId, projectId: String(project._id), project: dto });
  return dto;
}

export async function listProjects(workspaceId: string, userId: string, role: Role, query: { search?: string; status?: string; page: number; limit: number; sort?: string }) {
  const filter: Record<string, unknown> = { workspace: workspaceId };
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = { $regex: query.search, $options: 'i' };
  // Model C: Members see public projects + private projects they belong to.
  if ((role === 'member' || role === 'viewer')) Object.assign(filter, visibleProjectFilter(userId));
  const sort: Record<string, 1 | -1> = query.sort === 'name' ? { name: 1 } : query.sort === 'oldest' ? { createdAt: 1 } : { createdAt: -1 };
  const total = await Project.countDocuments(filter);
  const projects = await Project.find(filter).populate('members', 'name email avatarUrl').populate('createdBy', 'name email avatarUrl').sort(sort).skip((query.page - 1) * query.limit).limit(query.limit);
  const plains = await hydrateProjectMembers(projects);
  const items = [];
  for (const p of plains) items.push(projectDTO(p as never, await countsFor(String(p._id))));
  return { items, total };
}

export async function getProject(projectId: string, userId: string) {
  await resolveProjectMembership(projectId, userId);
  return populatedDTO(projectId);
}

export async function updateProject(projectId: string, userId: string, input: UpdateProjectInput) {
  const { project, workspaceId, role } = await resolveProjectMembership(projectId, userId);
  // Project edits (incl. status and member management) are Admin+ only.
  if (!canManage(role, 'admin')) throw forbidden('Only admins and owners can update projects');
  const prevStatus = project.status as string;
  const prevVisibility = isPublicProject(project as never) ? 'public' : 'private';
  if (input.name !== undefined) project.name = input.name;
  if (input.description !== undefined) project.description = input.description;
  if (input.color !== undefined) project.color = input.color;
  if (input.status !== undefined) project.status = input.status;
  if (input.visibility !== undefined) project.visibility = input.visibility;
  if (input.dueDate !== undefined) project.dueDate = input.dueDate;
  if (input.memberIds !== undefined) {
    await assertWorkspaceMembers(workspaceId, input.memberIds, 'Project members');
    // The creator always stays a project member.
    const nextMembers = [...new Set([...input.memberIds, String(project.createdBy)])];
    const existingJoined = new Map<string, Date>();
    for (const entry of (project.memberJoinedAt as unknown as { user: unknown; joinedAt: Date }[]) ?? []) {
      existingJoined.set(String(entry.user), entry.joinedAt);
    }
    const now = new Date();
    project.members = nextMembers as never;
    project.memberJoinedAt = nextMembers.map((user) => ({ user, joinedAt: existingJoined.get(user) ?? now })) as never;
  }
  await project.save();
  const statusChanged = input.status !== undefined && input.status !== prevStatus;
  if (statusChanged && input.status === 'archived') {
    await logActivity({ workspaceId, projectId, actorId: userId, action: 'project.archived', message: `Archived project "${project.name}"`, visibility: 'audit' });
  } else if (statusChanged && prevStatus === 'archived') {
    await logActivity({ workspaceId, projectId, actorId: userId, action: 'project.unarchived', message: `Unarchived project "${project.name}"`, visibility: 'audit' });
  } else {
    await logActivity({ workspaceId, projectId, actorId: userId, action: 'project.updated', message: `Updated project "${project.name}"` });
  }
  const dto = await populatedDTO(projectId);
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.PROJECT_UPDATED, { workspaceId, projectId, project: dto });
  if (dto.visibility !== prevVisibility) {
    // Visibility flipped: clients outside the new audience still hold the
    // project in cache (public -> private) or have never seen it (private
    // -> public). A payload-free workspace ping forces a refetch; the
    // refetch itself is visibility-scoped, so nothing private leaks.
    emitToWorkspace(workspaceId, SOCKET_EVENTS.PROJECT_UPDATED, { workspaceId, projectId, visibility: dto.visibility });
  }
  return dto;
}

export async function deleteProject(projectId: string, userId: string) {
  const { project, role, workspaceId } = await resolveProjectMembership(projectId, userId);
  if (!canManage(role, 'admin')) throw forbidden('Only admins and owners can delete projects');
  const tasks = await Task.find({ project: projectId, workspace: workspaceId }).select('_id');
  const taskIds = tasks.map((t) => t._id);
  const attachments = await Attachment.find({ task: { $in: taskIds } }).select('storageKey storageResourceType');
  for (const att of attachments) await deleteFile(att.storageKey, att.storageResourceType);
  await Promise.all([
    Comment.deleteMany({ task: { $in: taskIds } }),
    Attachment.deleteMany({ task: { $in: taskIds } }),
    Task.deleteMany({ project: projectId, workspace: workspaceId }),
  ]);
  await logActivity({ workspaceId, projectId, actorId: userId, action: 'project.deleted', message: `Deleted project "${project.name}"`, visibility: 'audit' });
  await project.deleteOne();
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.PROJECT_DELETED, { workspaceId, projectId });
}

export async function archiveProject(projectId: string, userId: string) {
  const { project, workspaceId, role } = await resolveProjectMembership(projectId, userId);
  if (!canManage(role, 'admin')) throw forbidden('Only admins and owners can archive projects');
  project.status = 'archived';
  await project.save();
  await logActivity({ workspaceId, projectId, actorId: userId, action: 'project.archived', message: `Archived project "${project.name}"`, visibility: 'audit' });
  const dto = await populatedDTO(projectId);
  await emitToProjectAudience(workspaceId, project as never, SOCKET_EVENTS.PROJECT_UPDATED, { workspaceId, projectId, project: dto });
  return dto;
}
