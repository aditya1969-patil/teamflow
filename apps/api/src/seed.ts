import mongoose, { type Types } from 'mongoose';
import type { Priority, TaskStatus } from '@teamflow/shared';
import bcrypt from 'bcryptjs';
import { connectMongo } from './config/db.js';
import { User } from './models/User.js';
import { Workspace } from './models/Workspace.js';
import { WorkspaceMember } from './models/WorkspaceMember.js';
import { Project } from './models/Project.js';
import { Task } from './models/Task.js';
import { Comment } from './models/Comment.js';
import { Notification } from './models/Notification.js';
import { Activity } from './models/Activity.js';
import { POSITION_GAP } from './utils/helpers.js';

// Idempotent-ish: removes demo users/workspace (by slug + demo emails) and recreates.
async function upsertUser(name: string, email: string, password: string) {
  const passwordHash = await bcrypt.hash(password, 12);
  return User.findOneAndUpdate({ email }, { name, email, passwordHash, emailVerified: true, registrationPending: false }, { upsert: true, returnDocument: 'after' });
}

async function seed() {
  await connectMongo();
  const demoEmails = ['demo@teamflow.dev', 'admin@teamflow.dev', 'member@teamflow.dev'];
  const old = await Workspace.findOne({ slug: 'nova-studio' });
  if (old) {
    await Promise.all([
      Task.deleteMany({ workspace: old._id }), Project.deleteMany({ workspace: old._id }),
      Comment.deleteMany({ workspace: old._id }), Notification.deleteMany({ workspace: old._id }),
      Activity.deleteMany({ workspace: old._id }), WorkspaceMember.deleteMany({ workspace: old._id }),
    ]);
    await old.deleteOne();
  }

  const owner = await upsertUser('Demo Owner', 'demo@teamflow.dev', 'Demo@12345');
  const admin = await upsertUser('Ava Admin', 'admin@teamflow.dev', 'Admin@12345');
  const member = await upsertUser('Milo Member', 'member@teamflow.dev', 'Member@12345');
  void demoEmails;

  const ws = await Workspace.create({ name: 'Nova Studio', slug: 'nova-studio', owner: owner._id });
  await WorkspaceMember.create([
    { workspace: ws._id, user: owner._id, role: 'owner' },
    { workspace: ws._id, user: admin._id, role: 'admin' },
    { workspace: ws._id, user: member._id, role: 'member' },
  ]);

  const joinedAt = new Date();
  const p1 = await Project.create({ workspace: ws._id, name: 'Website Redesign', description: 'Refresh marketing site and landing pages', color: '#6366f1', status: 'active', dueDate: new Date(Date.now() + 21 * 86400000), members: [owner._id, admin._id, member._id], memberJoinedAt: [owner._id, admin._id, member._id].map((user) => ({ user, joinedAt })), createdBy: owner._id });
  const p2 = await Project.create({ workspace: ws._id, name: 'Mobile App MVP', description: 'First release of the companion app', color: '#06b6d4', status: 'active', dueDate: new Date(Date.now() + 45 * 86400000), members: [owner._id, admin._id], memberJoinedAt: [owner._id, admin._id].map((user) => ({ user, joinedAt })), createdBy: owner._id });
  const p3 = await Project.create({ workspace: ws._id, name: 'Brand Refresh', description: 'Logo, guidelines and asset library', color: '#f59e0b', status: 'active', members: [owner._id, member._id], memberJoinedAt: [owner._id, member._id].map((user) => ({ user, joinedAt })), createdBy: admin._id });

  const day = 86400000;
  const defs: { project: Types.ObjectId; title: string; status: TaskStatus; priority: Priority; assignees: Types.ObjectId[]; due: number; labels?: string[] }[] = [
    { project: p1._id, title: 'Design homepage hero', status: 'in-progress', priority: 'high', assignees: [member._id], due: 2, labels: ['design'] },
    { project: p1._id, title: 'Audit current analytics', status: 'todo', priority: 'medium', assignees: [admin._id], due: 5 },
    { project: p1._id, title: 'Write landing page copy', status: 'review', priority: 'medium', assignees: [owner._id], due: 1, labels: ['content'] },
    { project: p1._id, title: 'Set up staging environment', status: 'done', priority: 'high', assignees: [admin._id], due: -3 },
    { project: p1._id, title: 'Fix mobile nav overlap', status: 'todo', priority: 'urgent', assignees: [member._id], due: 0, labels: ['bug'] },
    { project: p1._id, title: 'Optimize hero images', status: 'todo', priority: 'low', assignees: [], due: 7 },
    { project: p2._id, title: 'Define MVP feature list', status: 'done', priority: 'high', assignees: [owner._id], due: -5 },
    { project: p2._id, title: 'Build onboarding flow', status: 'in-progress', priority: 'high', assignees: [member._id, admin._id], due: 4 },
    { project: p2._id, title: 'Push notification setup', status: 'todo', priority: 'medium', assignees: [admin._id], due: 9 },
    { project: p2._id, title: 'App store screenshots', status: 'review', priority: 'low', assignees: [member._id], due: 3 },
    { project: p3._id, title: 'Logo concepts round 2', status: 'in-progress', priority: 'medium', assignees: [member._id], due: 6, labels: ['design'] },
    { project: p3._id, title: 'Brand guideline draft', status: 'todo', priority: 'medium', assignees: [owner._id], due: 12 },
    { project: p3._id, title: 'Collect competitor references', status: 'done', priority: 'low', assignees: [member._id], due: -2 },
    { project: p1._id, title: 'Overdue: renew domain', status: 'todo', priority: 'urgent', assignees: [owner._id], due: -1 },
  ];
  const positions = new Map<string, number>();
  const created: { _id: Types.ObjectId }[] = [];
  for (const d of defs) {
    const key = `${String(d.project)}:${d.status}`;
    const pos = (positions.get(key) ?? 0) + POSITION_GAP;
    positions.set(key, pos);
    const t = await Task.create({
      workspace: ws._id, project: d.project, title: d.title, description: `Seeded task: ${d.title}`,
      status: d.status, priority: d.priority, position: pos, labels: d.labels ?? [],
      dueDate: new Date(Date.now() + d.due * day), assignees: d.assignees, createdBy: owner._id,
      completedAt: d.status === 'done' ? new Date(Date.now() - 2 * day) : null,
      completedBy: d.status === 'done' ? (d.assignees[0] ?? owner._id) : null,
      completionHistory: d.status === 'done'
        ? [{ action: 'completed', by: d.assignees[0] ?? owner._id, at: new Date(Date.now() - 2 * day) }]
        : [],
      subtasks: d.title.includes('hero') ? [{ title: 'Sketch layout', done: true }, { title: 'Pick imagery', done: false }] : [],
    });
    created.push(t);
  }

  await Comment.create([
    { workspace: ws._id, task: created[0]!._id, author: admin._id, body: '@Milo Member please share the latest hero draft today', mentions: [member._id] },
    { workspace: ws._id, task: created[0]!._id, author: member._id, body: 'Sharing in an hour, refining spacing now', mentions: [] },
    { workspace: ws._id, task: created[4]!._id, author: owner._id, body: 'This is blocking QA, priority please', mentions: [] },
  ]);
  await Notification.create([
    { user: member._id, workspace: ws._id, type: 'comment_mention', title: 'You were mentioned in a comment', body: 'please share the latest hero draft today', link: `/app/projects/${String(p1._id)}?task=${String(created[0]!._id)}`, metadata: { taskId: String(created[0]!._id), projectId: String(p1._id) } },
    { user: owner._id, workspace: ws._id, type: 'due_reminder', title: 'Task due soon', body: '"Overdue: renew domain" needs attention' },
  ]);
  await Activity.create([
    { workspace: ws._id, project: p1._id, task: created[0]!._id, actor: admin._id, action: 'comment.added', message: 'Commented on "Design homepage hero"' },
    { workspace: ws._id, project: p1._id, actor: owner._id, action: 'project.created', message: 'Created project "Website Redesign"' },
  ]);

  console.log('Seed complete. Demo logins: demo@teamflow.dev/Demo@12345, admin@teamflow.dev/Admin@12345, member@teamflow.dev/Member@12345');
  await mongoose.disconnect();
}
seed().catch(async (err) => { console.error(err); await mongoose.disconnect().catch(() => undefined); process.exit(1); });
