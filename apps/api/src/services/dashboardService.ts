import type { Types } from 'mongoose';
import type { TaskStatus, Role } from '@teamflow/shared';
import { Task } from '../models/Task.js';
import { Project } from '../models/Project.js';
import { Activity } from '../models/Activity.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { taskDTO, projectDTO, activityDTO } from './mappers.js';
import { getVisibleProjectIds, visibleProjectFilter, hydrateProjectMembers } from './projectService.js';
import { activityVisibilityFilter } from './miscService.js';
import { Comment } from '../models/Comment.js';
import { Attachment } from '../models/Attachment.js';

async function toDTOs(tasks: { _id: Types.ObjectId }[]) {
  const out: ReturnType<typeof taskDTO>[] = [];
  for (const t of tasks) {
    const [commentCount, attachmentCount] = await Promise.all([Comment.countDocuments({ task: t._id }), Attachment.countDocuments({ task: t._id })]);
    out.push(taskDTO(t as never, { commentCount, attachmentCount }));
  }
  return out;
}
function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function endOfDay(d: Date) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }

export async function getDashboard(workspaceId: string, userId: string, role: Role) {
  const now = new Date();
  // Model C: project lists and workspace-wide counts are scoped to the
  // projects a Member may see (public + their private ones); "my tasks"
  // stays assignment-based.
  const memberProjectIds = (role === 'member' || role === 'viewer') ? await getVisibleProjectIds(workspaceId, userId) : null;
  const taskScope: Record<string, unknown> = memberProjectIds ? { project: { $in: memberProjectIds } } : {};
  const myBase = { workspace: workspaceId, assignees: userId, status: { $ne: 'done' as const } };
  const todayFilter = { ...myBase, dueDate: { $gte: startOfDay(now), $lte: endOfDay(now) } };
  const upcomingFilter = { ...myBase, dueDate: { $gt: endOfDay(now) } };
  const overdueFilter = { ...myBase, dueDate: { $lt: startOfDay(now) } };
  const populateTask = (q: ReturnType<typeof Task.find>) => q.populate('assignees', 'name email avatarUrl').populate('completedBy', 'name').populate('completionHistory.by', 'name');
  const [todayTasks, upcomingTasks, overdueTasks, allMy, todayCount, upcomingCount, overdueMyCount] = await Promise.all([
    populateTask(Task.find(todayFilter)).sort({ dueDate: 1 }).limit(10),
    populateTask(Task.find(upcomingFilter)).sort({ dueDate: 1 }).limit(10),
    populateTask(Task.find(overdueFilter)).sort({ dueDate: 1 }).limit(10),
    populateTask(Task.find(myBase)).sort({ dueDate: 1 }).limit(10),
    // Real counts via countDocuments — list lengths capped at 10 undercount.
    Task.countDocuments(todayFilter),
    Task.countDocuments(upcomingFilter),
    Task.countDocuments(overdueFilter),
  ]);
  const projectFilter: Record<string, unknown> = { workspace: workspaceId, status: 'active' };
  if ((role === 'member' || role === 'viewer')) Object.assign(projectFilter, visibleProjectFilter(userId));
  const projects = await hydrateProjectMembers(await Project.find(projectFilter).populate('members', 'name email avatarUrl').populate('createdBy', 'name email avatarUrl').sort({ createdAt: -1 }).limit(10));
  const projectSummaries: ReturnType<typeof projectDTO>[] = [];
  for (const p of projects) {
    const [total, done] = await Promise.all([Task.countDocuments({ project: String(p._id) }), Task.countDocuments({ project: String(p._id), status: 'done' })]);
    projectSummaries.push(projectDTO(p as never, { total, done }));
  }
  const activityFilter: Record<string, unknown> = { workspace: workspaceId };
  const visibility = await activityVisibilityFilter(workspaceId, userId, role);
  if (visibility) activityFilter.$and = [visibility];
  const activity = await Activity.find(activityFilter).populate('actor', 'name email avatarUrl').sort({ createdAt: -1 }).limit(15);
  const [totalTasks, completedTasks, overdueCount, activeProjects] = await Promise.all([
    Task.countDocuments({ workspace: workspaceId, ...taskScope }),
    Task.countDocuments({ workspace: workspaceId, status: 'done', ...taskScope }),
    Task.countDocuments({ workspace: workspaceId, status: { $ne: 'done' as const }, dueDate: { $lt: now }, ...taskScope }),
    Project.countDocuments(projectFilter),
  ]);
  const [today, upcoming, overdue, items] = await Promise.all([toDTOs(todayTasks), toDTOs(upcomingTasks), toDTOs(overdueTasks), toDTOs(allMy)]);
  return {
    myTasks: { today, upcoming, overdue, counts: { today: todayCount, upcoming: upcomingCount, overdue: overdueMyCount }, items },
    projectSummaries,
    recentActivity: activity.map((a) => activityDTO(a as never)),
    stats: { totalTasks, completedTasks, overdueTasks: overdueCount, activeProjects },
  };
}

export async function getAnalytics(workspaceId: string, range: string, userId: string, role: Role) {
  const weeks = range === '12w' ? 12 : range === '8w' ? 8 : 4;
  const since = new Date(Date.now() - weeks * 7 * 24 * 60 * 60 * 1000);
  // Model C: analytics counts are scoped to the projects a Member may see.
  const memberProjectIds = (role === 'member' || role === 'viewer') ? await getVisibleProjectIds(workspaceId, userId) : null;
  const taskScope: Record<string, unknown> = memberProjectIds ? { project: { $in: memberProjectIds } } : {};
  const statuses: TaskStatus[] = ['todo', 'in-progress', 'review', 'done'];
  const byStatus: { status: string; count: number }[] = [];
  for (const s of statuses) byStatus.push({ status: s, count: await Task.countDocuments({ workspace: workspaceId, status: s, ...taskScope }) });

  const completedPerWeek: { week: string; count: number }[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const end = new Date(Date.now() - i * 7 * 24 * 60 * 60 * 1000);
    const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
    const count = await Task.countDocuments({ workspace: workspaceId, status: 'done', completedAt: { $gte: start, $lt: end }, ...taskScope });
    completedPerWeek.push({ week: start.toISOString().slice(0, 10), count });
  }

  const members = await WorkspaceMember.find({ workspace: workspaceId }).populate('user', 'name email');
  const workload: { userId: string; name: string; open: number; completed: number }[] = [];
  for (const m of members) {
    const u = m.user as unknown as { _id: unknown; name: string };
    const [open, completed] = await Promise.all([
      Task.countDocuments({ workspace: workspaceId, assignees: String(u._id), status: { $ne: 'done' as const }, ...taskScope }),
      Task.countDocuments({ workspace: workspaceId, assignees: String(u._id), status: 'done', completedAt: { $gte: since }, ...taskScope }),
    ]);
    workload.push({ userId: String(u._id), name: u.name, open, completed });
  }
  const overdue = await Task.countDocuments({ workspace: workspaceId, status: { $ne: 'done' as const }, dueDate: { $lt: new Date() }, ...taskScope });
  return { byStatus, completedPerWeek, workload, overdue };
}
