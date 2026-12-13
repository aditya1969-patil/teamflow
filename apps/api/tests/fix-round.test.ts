// Env must be set BEFORE importing app/env modules.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars-long!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long!';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
for (const k of ['EMAILJS_SERVICE_ID','EMAILJS_PUBLIC_KEY','EMAILJS_PRIVATE_KEY','EMAILJS_TEMPLATE_OTP','EMAILJS_TEMPLATE_INVITE','EMAILJS_TEMPLATE_GENERIC']) delete process.env[k];

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app: import('express').Express;
let mongo: MongoMemoryServer;
const mailLog: string[] = [];

let ownerToken = '';
let ownerId = '';
let member1Token = '';
let member1Id = '';
let member2Token = '';
let member2Id = '';
let outsiderToken = '';
let outsiderId = '';
let workspaceId = '';
let p1Id = '';
let p2Id = '';
let t1Id = '';
let t2Id = '';
let tDueId = '';
let tP2Id = '';
let attachment1Id = '';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForMail(substr: string): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    if (mailLog.some((l) => l.includes(substr))) return true;
    await sleep(50);
  }
  return false;
}

async function waitForOtp(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const lines = mailLog.filter((l) => l.includes(`To: ${email}`) && /OTP: (\d{6})/.test(l));
    if (lines.length) return /OTP: (\d{6})/.exec(lines[lines.length - 1]!)![1]!;
    await sleep(50);
  }
  throw new Error(`No OTP mail for ${email}`);
}

/** v2 OTP registration: register (no tokens) -> verify-otp (tokens). */
async function register(name: string, email: string, workspaceName?: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'Password123', workspaceName });
  expect(reg.status).toBe(201);
  expect(reg.body.data.status).toBe('otp_required');
  const otp = await waitForOtp(email);
  const res = await request(app).post('/api/v1/auth/verify-otp').send({ email, otp });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken as string, id: res.body.data.user.id as string };
}

async function inviteAndAccept(email: string, userToken: string) {
  const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken)).send({ email, role: 'member' });
  expect(inv.status).toBe(201);
  const { Invite } = await import('../src/models/Invite.js');
  const { sha256, randomToken } = await import('../src/utils/helpers.js');
  const raw = randomToken();
  await Invite.updateOne({ _id: inv.body.data.id }, { tokenHash: sha256(raw) });
  const accept = await request(app).post('/api/v1/invites/accept').set(auth(userToken)).send({ token: raw });
  expect(accept.status).toBe(200);
}

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { mailLog.push(args.map(String).join(' ')); });
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  const { createApp } = await import('../src/app.js');
  const { initJobs } = await import('../src/jobs/index.js');
  await mongoose.connect(mongo.getUri());
  initJobs();
  app = createApp();

  const owner = await register('Fix Owner', 'owner@fix.dev', 'Fix WS');
  ownerToken = owner.token; ownerId = owner.id;
  const ws = await request(app).get('/api/v1/workspaces').set(auth(ownerToken));
  workspaceId = ws.body.data[0].id;

  const m1 = await register('Member One', 'member1@fix.dev');
  member1Token = m1.token; member1Id = m1.id;
  const m2 = await register('Member Two', 'member2@fix.dev');
  member2Token = m2.token; member2Id = m2.id;
  const out = await register('Outsider', 'outsider@fix.dev', 'Other WS');
  outsiderToken = out.token; outsiderId = out.id;

  await inviteAndAccept('member1@fix.dev', member1Token);
  await inviteAndAccept('member2@fix.dev', member2Token);

  const p1 = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken))
    .send({ name: 'Alpha Project', memberIds: [member1Id, member2Id] });
  expect(p1.status).toBe(201);
  p1Id = p1.body.data.id;
  const p2 = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken))
    .send({ name: 'Hidden Project', visibility: 'private' });
  expect(p2.status).toBe(201);
  p2Id = p2.body.data.id;

  const t1 = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken))
    .send({ title: 'Member task', assigneeIds: [member1Id] });
  expect(t1.status).toBe(201);
  t1Id = t1.body.data.id;
  const t2 = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken))
    .send({ title: 'Owner task', assigneeIds: [ownerId] });
  expect(t2.status).toBe(201);
  t2Id = t2.body.data.id;
  const tDue = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken))
    .send({ title: 'Due soon task', assigneeIds: [member1Id], dueDate: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() });
  expect(tDue.status).toBe(201);
  tDueId = tDue.body.data.id;
  const tP2 = await request(app).post(`/api/v1/projects/${p2Id}/tasks`).set(auth(ownerToken))
    .send({ title: 'Hidden task', assigneeIds: [ownerId] });
  expect(tP2.status).toBe(201);
  tP2Id = tP2.body.data.id;
}, 90000);

afterAll(async () => {
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('action URL contracts (BUG-3)', () => {
  it('OTP mail, invite and reset URLs match web routes', async () => {
    await register('Url Check', 'urlcheck@fix.dev');
    expect(mailLog.some((l) => l.includes('To: urlcheck@fix.dev') && /OTP: \d{6}/.test(l))).toBe(true);

    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken)).send({ email: 'invitee@fix.dev', role: 'member' });
    expect(inv.status).toBe(201);
    expect(await waitForMail('/invite/accept?token=')).toBe(true);
    expect(mailLog.some((l) => l.includes('/invites/accept'))).toBe(false);

    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'owner@fix.dev' });
    expect(forgot.status).toBe(200);
    expect(await waitForMail('/reset-password?token=')).toBe(true);
  });
});

describe('pending invites list (BUG-6)', () => {
  it('shows only pending invites; revoke and accept remove them', async () => {
    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken)).send({ email: 'pending@fix.dev', role: 'member' });
    expect(inv.status).toBe(201);
    const list1 = await request(app).get(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken));
    expect(list1.body.data.filter((i: { email: string }) => i.email === 'pending@fix.dev')).toHaveLength(1);

    const revoke = await request(app).delete(`/api/v1/workspaces/${workspaceId}/invites/${inv.body.data.id}`).set(auth(ownerToken));
    expect(revoke.status).toBe(200);
    const list2 = await request(app).get(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken));
    expect(list2.body.data.filter((i: { email: string }) => i.email === 'pending@fix.dev')).toHaveLength(0);

    const pendingUser = await register('Pending User', 'pending@fix.dev');
    await inviteAndAccept('pending@fix.dev', pendingUser.token);
    const list3 = await request(app).get(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken));
    expect(list3.body.data.filter((i: { email: string }) => i.email === 'pending@fix.dev')).toHaveLength(0);
  });
});

describe('IMP-4 v2 permissions (private project scoping)', () => {
  it('project DTO carries members with joinedAt', async () => {
    const res = await request(app).get(`/api/v1/projects/${p1Id}`).set(auth(ownerToken));
    expect(res.status).toBe(200);
    const member1 = res.body.data.members.find((m: { id: string }) => m.id === member1Id);
    expect(member1).toBeTruthy();
    expect(member1.email).toBe('member1@fix.dev');
    expect(typeof member1.joinedAt).toBe('string');
    expect(res.body.data.memberIds).toContain(member2Id);
  });

  it('task assignment notification carries taskId+projectId and /app link', async () => {
    const res = await request(app).get('/api/v1/notifications').set(auth(member1Token));
    const assigned = res.body.data.items.find((n: { type: string; metadata?: { taskId?: string } }) => n.type === 'task_assigned' && n.metadata?.taskId === t1Id);
    expect(assigned).toBeTruthy();
    expect(assigned.metadata.projectId).toBe(p1Id);
    expect(assigned.link).toBe(`/app/projects/${p1Id}?task=${t1Id}`);
  });

  it('member cannot create, update or archive projects', async () => {
    const create = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(member1Token)).send({ name: 'Member Project' });
    expect(create.status).toBe(403);
    const update = await request(app).patch(`/api/v1/projects/${p1Id}`).set(auth(member1Token)).send({ name: 'Renamed' });
    expect(update.status).toBe(403);
    const archive = await request(app).post(`/api/v1/projects/${p1Id}/archive`).set(auth(member1Token));
    expect(archive.status).toBe(403);
  });

  it('member cannot create tasks; can move assigned but not unassigned tasks', async () => {
    const create = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(member1Token)).send({ title: 'Member-made task' });
    expect(create.status).toBe(403);
    const moveOther = await request(app).patch(`/api/v1/tasks/${t2Id}/move`).set(auth(member1Token)).send({ status: 'in-progress', position: 100 });
    expect(moveOther.status).toBe(403);
    const moveOwn = await request(app).patch(`/api/v1/tasks/${t1Id}/move`).set(auth(member1Token)).send({ status: 'in-progress', position: 100 });
    expect(moveOwn.status).toBe(200);
    expect(moveOwn.body.data.status).toBe('in-progress');
    const editOther = await request(app).patch(`/api/v1/tasks/${t2Id}`).set(auth(member1Token)).send({ title: 'Hijacked' });
    expect(editOther.status).toBe(403);
  });

  it('member cannot reassign tasks', async () => {
    const res = await request(app).patch(`/api/v1/tasks/${t1Id}`).set(auth(member1Token)).send({ assigneeIds: [ownerId] });
    expect(res.status).toBe(403);
  });

  it('private project: non-member gets 403 and it is invisible in list/search/dashboard', async () => {
    const get = await request(app).get(`/api/v1/projects/${p2Id}`).set(auth(member1Token));
    expect(get.status).toBe(403);
    expect(JSON.stringify(get.body)).not.toContain('Hidden');
    const tasks = await request(app).get(`/api/v1/projects/${p2Id}/tasks`).set(auth(member1Token));
    expect(tasks.status).toBe(403);
    const task = await request(app).get(`/api/v1/tasks/${tP2Id}`).set(auth(member1Token));
    expect(task.status).toBe(403);

    const list = await request(app).get(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(member1Token));
    const ids = list.body.data.items.map((p: { id: string }) => p.id);
    expect(ids).toContain(p1Id);
    expect(ids).not.toContain(p2Id);

    const search = await request(app).get(`/api/v1/workspaces/${workspaceId}/search?q=Hidden`).set(auth(member1Token));
    expect(search.body.data.projects).toHaveLength(0);
    expect(search.body.data.tasks).toHaveLength(0);
    const ownerSearch = await request(app).get(`/api/v1/workspaces/${workspaceId}/search?q=Hidden`).set(auth(ownerToken));
    expect(ownerSearch.body.data.projects.length).toBeGreaterThan(0);

    const dash = await request(app).get(`/api/v1/workspaces/${workspaceId}/dashboard`).set(auth(member1Token));
    expect(dash.body.data.projectSummaries.map((p: { id: string }) => p.id)).not.toContain(p2Id);
    expect(dash.body.data.stats.totalTasks).toBe(3);
    const ownerDash = await request(app).get(`/api/v1/workspaces/${workspaceId}/dashboard`).set(auth(ownerToken));
    expect(ownerDash.body.data.stats.totalTasks).toBe(4);
  });

  it('comment delete: author or Admin+ only', async () => {
    const c1 = await request(app).post(`/api/v1/tasks/${t1Id}/comments`).set(auth(member1Token)).send({ body: 'Member one comment' });
    expect(c1.status).toBe(201);
    const byOther = await request(app).delete(`/api/v1/tasks/${t1Id}/comments/${c1.body.data.id}`).set(auth(member2Token));
    expect(byOther.status).toBe(403);
    const byAuthor = await request(app).delete(`/api/v1/tasks/${t1Id}/comments/${c1.body.data.id}`).set(auth(member1Token));
    expect(byAuthor.status).toBe(200);

    const c2 = await request(app).post(`/api/v1/tasks/${t1Id}/comments`).set(auth(ownerToken)).send({ body: 'Owner comment' });
    const memberDeletesOwner = await request(app).delete(`/api/v1/tasks/${t1Id}/comments/${c2.body.data.id}`).set(auth(member1Token));
    expect(memberDeletesOwner.status).toBe(403);
    const ownerDeletes = await request(app).delete(`/api/v1/tasks/${t1Id}/comments/${c2.body.data.id}`).set(auth(ownerToken));
    expect(ownerDeletes.status).toBe(200);
  });

  it('attachment upload requires task-editor rights', async () => {
    const denied = await request(app).post(`/api/v1/tasks/${t2Id}/attachments`).set(auth(member1Token))
      .attach('file', Buffer.from('nope'), { filename: 'note.txt', contentType: 'text/plain' });
    expect(denied.status).toBe(403);
    const allowed = await request(app).post(`/api/v1/tasks/${t1Id}/attachments`).set(auth(member1Token))
      .attach('file', Buffer.from('hello attachment'), { filename: 'note.txt', contentType: 'text/plain' });
    expect(allowed.status).toBe(201);
    attachment1Id = allowed.body.data.id;
    expect(allowed.body.data.url).toBe(`/api/v1/attachments/${attachment1Id}/download`);
  });
});

describe('Model C project visibility (public/private)', () => {
  let pubId = '';
  let pubTaskId = '';

  it('new projects default to public; non-member Member sees, opens, comments — but cannot create tasks', async () => {
    const created = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken))
      .send({ name: 'Open Project' });
    expect(created.status).toBe(201);
    expect(created.body.data.visibility).toBe('public');
    pubId = created.body.data.id;

    const task = await request(app).post(`/api/v1/projects/${pubId}/tasks`).set(auth(ownerToken))
      .send({ title: 'Open task', assigneeIds: [ownerId] });
    expect(task.status).toBe(201);
    pubTaskId = task.body.data.id;

    // member1 was never added to this project.
    const list = await request(app).get(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(member1Token));
    expect(list.body.data.items.map((p: { id: string }) => p.id)).toContain(pubId);
    const get = await request(app).get(`/api/v1/projects/${pubId}`).set(auth(member1Token));
    expect(get.status).toBe(200);
    const tasks = await request(app).get(`/api/v1/projects/${pubId}/tasks`).set(auth(member1Token));
    expect(tasks.status).toBe(200);
    expect(tasks.body.data.items ?? tasks.body.data).toBeTruthy();
    const search = await request(app).get(`/api/v1/workspaces/${workspaceId}/search?q=Open`).set(auth(member1Token));
    expect(search.body.data.projects.map((p: { id: string }) => p.id)).toContain(pubId);
    const dash = await request(app).get(`/api/v1/workspaces/${workspaceId}/dashboard`).set(auth(member1Token));
    expect(dash.body.data.projectSummaries.map((p: { id: string }) => p.id)).toContain(pubId);

    const comment = await request(app).post(`/api/v1/tasks/${pubTaskId}/comments`).set(auth(member1Token)).send({ body: 'Public viewer comment' });
    expect(comment.status).toBe(201);
    const createTask = await request(app).post(`/api/v1/projects/${pubId}/tasks`).set(auth(member1Token)).send({ title: 'Member-made task' });
    expect(createTask.status).toBe(403);
    const editOther = await request(app).patch(`/api/v1/tasks/${pubTaskId}`).set(auth(member1Token)).send({ title: 'Hijacked' });
    expect(editOther.status).toBe(403);
  });

  it('Admin toggles public -> private -> public and Member view follows', async () => {
    const toPrivate = await request(app).patch(`/api/v1/projects/${pubId}`).set(auth(ownerToken)).send({ visibility: 'private' });
    expect(toPrivate.status).toBe(200);
    expect(toPrivate.body.data.visibility).toBe('private');

    const get = await request(app).get(`/api/v1/projects/${pubId}`).set(auth(member1Token));
    expect(get.status).toBe(403);
    expect(JSON.stringify(get.body)).not.toContain('Open Project');
    const list = await request(app).get(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(member1Token));
    expect(list.body.data.items.map((p: { id: string }) => p.id)).not.toContain(pubId);
    const search = await request(app).get(`/api/v1/workspaces/${workspaceId}/search?q=Open`).set(auth(member1Token));
    expect(search.body.data.projects.map((p: { id: string }) => p.id)).not.toContain(pubId);
    expect(search.body.data.tasks.map((t: { id: string }) => t.id)).not.toContain(pubTaskId);
    const dash = await request(app).get(`/api/v1/workspaces/${workspaceId}/dashboard`).set(auth(member1Token));
    expect(dash.body.data.projectSummaries.map((p: { id: string }) => p.id)).not.toContain(pubId);
    const activity = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?projectId=${pubId}&limit=100`).set(auth(member1Token));
    expect(activity.body.data.items).toHaveLength(0);

    // Member cannot toggle visibility themselves.
    const memberToggle = await request(app).patch(`/api/v1/projects/${pubId}`).set(auth(member1Token)).send({ visibility: 'public' });
    expect(memberToggle.status).toBe(403);

    const toPublic = await request(app).patch(`/api/v1/projects/${pubId}`).set(auth(ownerToken)).send({ visibility: 'public' });
    expect(toPublic.status).toBe(200);
    const getAgain = await request(app).get(`/api/v1/projects/${pubId}`).set(auth(member1Token));
    expect(getAgain.status).toBe(200);
  });

  it('legacy project without a visibility field is treated as public', async () => {
    const { Project } = await import('../src/models/Project.js');
    await Project.updateOne({ _id: pubId }, { $unset: { visibility: 1 } });
    const get = await request(app).get(`/api/v1/projects/${pubId}`).set(auth(member1Token));
    expect(get.status).toBe(200);
    expect(get.body.data.visibility).toBe('public');
    const list = await request(app).get(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(member1Token));
    expect(list.body.data.items.map((p: { id: string }) => p.id)).toContain(pubId);
  });
});

describe('IMP-3 Done flow', () => {
  it('rejects direct Done creation; stamps and clears completedBy', async () => {
    const create = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken)).send({ title: 'Born done', status: 'done' });
    expect(create.status).toBe(400);

    const done = await request(app).patch(`/api/v1/tasks/${t1Id}/move`).set(auth(member1Token)).send({ status: 'done', position: 100 });
    expect(done.status).toBe(200);
    expect(done.body.data.completedBy.id).toBe(member1Id);
    expect(done.body.data.completedBy.name).toBe('Member One');
    expect(done.body.data.completedAt).toBeTruthy();

    const reopened = await request(app).patch(`/api/v1/tasks/${t1Id}/move`).set(auth(member1Token)).send({ status: 'todo', position: 100 });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.completedBy).toBeNull();
    expect(reopened.body.data.completedAt).toBeNull();

    const viaUpdate = await request(app).patch(`/api/v1/tasks/${t1Id}`).set(auth(ownerToken)).send({ status: 'done' });
    expect(viaUpdate.body.data.completedBy.id).toBe(ownerId);
    const back = await request(app).patch(`/api/v1/tasks/${t1Id}`).set(auth(ownerToken)).send({ status: 'review' });
    expect(back.body.data.completedBy).toBeNull();
  });
});

describe('BUG-11 membership validation', () => {
  it('rejects outsider assignees and project members without notifying', async () => {
    const create = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken)).send({ title: 'Outsider task', assigneeIds: [outsiderId] });
    expect(create.status).toBe(400);
    const update = await request(app).patch(`/api/v1/tasks/${t2Id}`).set(auth(ownerToken)).send({ assigneeIds: [outsiderId] });
    expect(update.status).toBe(400);
    const project = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken)).send({ name: 'Outsider Project', memberIds: [outsiderId] });
    expect(project.status).toBe(400);
    const memberUpdate = await request(app).patch(`/api/v1/projects/${p1Id}`).set(auth(ownerToken)).send({ memberIds: [ownerId, member1Id, member2Id, outsiderId] });
    expect(memberUpdate.status).toBe(400);

    const outsiderNotifs = await request(app).get('/api/v1/notifications').set(auth(outsiderToken));
    expect(outsiderNotifs.body.data.items).toHaveLength(0);
  });
});

describe('identity-bound mentions (IMP-7)', () => {
  it('notifies exactly the selected project members', async () => {
    const before2 = await request(app).get('/api/v1/notifications/unread-count').set(auth(member2Token));
    const before1 = await request(app).get('/api/v1/notifications/unread-count').set(auth(member1Token));
    const c = await request(app).post(`/api/v1/tasks/${t2Id}/comments`).set(auth(ownerToken))
      .send({ body: '@Member Two please check', mentionUserIds: [member2Id] });
    expect(c.status).toBe(201);
    expect(c.body.data.mentions).toEqual([member2Id]);
    const after2 = await request(app).get('/api/v1/notifications/unread-count').set(auth(member2Token));
    const after1 = await request(app).get('/api/v1/notifications/unread-count').set(auth(member1Token));
    expect(after2.body.data.count).toBe(before2.body.data.count + 1);
    expect(after1.body.data.count).toBe(before1.body.data.count);
  });

  it('free-text @names notify nobody; non-project-member mentions are rejected', async () => {
    const c = await request(app).post(`/api/v1/tasks/${t2Id}/comments`).set(auth(ownerToken)).send({ body: '@Member One hi there' });
    expect(c.status).toBe(201);
    expect(c.body.data.mentions).toEqual([]);

    const outsiderMention = await request(app).post(`/api/v1/tasks/${t2Id}/comments`).set(auth(ownerToken))
      .send({ body: 'hi', mentionUserIds: [outsiderId] });
    expect(outsiderMention.status).toBe(400);

    const nonProjectMention = await request(app).post(`/api/v1/tasks/${tP2Id}/comments`).set(auth(ownerToken))
      .send({ body: 'hi', mentionUserIds: [member1Id] });
    expect(nonProjectMention.status).toBe(400);
  });
});

describe('authenticated attachment download (BUG-10)', () => {
  it('requires auth and project membership; members can download', async () => {
    const noAuth = await request(app).get(`/api/v1/attachments/${attachment1Id}/download`);
    expect(noAuth.status).toBe(401);
    const outsider = await request(app).get(`/api/v1/attachments/${attachment1Id}/download`).set(auth(outsiderToken));
    expect(outsider.status).toBe(403);
    const member = await request(app).get(`/api/v1/attachments/${attachment1Id}/download`).set(auth(member2Token));
    expect(member.status).toBe(200);
    expect(member.text).toContain('hello attachment');
    expect(member.headers['content-disposition']).toContain('note.txt');
    // The old public static path no longer serves attachments.
    const legacy = await request(app).get('/uploads/note.txt');
    expect(legacy.status).toBe(404);
  });
});

describe('due reminders (BUG-8)', () => {
  it('creates one reminder with projectId metadata and dedupes while unread', async () => {
    const { runDueReminders } = await import('../src/jobs/index.js');
    const sent1 = await runDueReminders();
    expect(sent1).toBeGreaterThanOrEqual(1);
    const list1 = await request(app).get('/api/v1/notifications?limit=100').set(auth(member1Token));
    const reminders1 = list1.body.data.items.filter((n: { type: string; metadata?: { taskId?: string } }) => n.type === 'due_reminder' && n.metadata?.taskId === tDueId);
    expect(reminders1).toHaveLength(1);
    expect(reminders1[0].metadata.projectId).toBe(p1Id);
    expect(reminders1[0].link).toBe(`/app/projects/${p1Id}?task=${tDueId}`);

    await runDueReminders();
    const list2 = await request(app).get('/api/v1/notifications?limit=100').set(auth(member1Token));
    const reminders2 = list2.body.data.items.filter((n: { type: string; metadata?: { taskId?: string } }) => n.type === 'due_reminder' && n.metadata?.taskId === tDueId);
    expect(reminders2).toHaveLength(1);

    // Once read, a later run may remind again (unread-based dedupe).
    await request(app).patch(`/api/v1/notifications/${reminders1[0].id}/read`).set(auth(member1Token));
    await runDueReminders();
    const list3 = await request(app).get('/api/v1/notifications?limit=100').set(auth(member1Token));
    const reminders3 = list3.body.data.items.filter((n: { type: string; metadata?: { taskId?: string } }) => n.type === 'due_reminder' && n.metadata?.taskId === tDueId);
    expect(reminders3).toHaveLength(2);
  });
});

describe('activity visibility + filters (IMP-4 v2)', () => {
  it('audit entries are visible to actor and Owner/Admin only', async () => {
    const up = await request(app).post(`/api/v1/tasks/${t1Id}/attachments`).set(auth(member1Token))
      .attach('file', Buffer.from('to be deleted'), { filename: 'temp.txt', contentType: 'text/plain' });
    expect(up.status).toBe(201);
    const del = await request(app).delete(`/api/v1/attachments/${up.body.data.id}`).set(auth(member1Token));
    expect(del.status).toBe(200);

    const ownerFeed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(ownerToken));
    const auditEntry = ownerFeed.body.data.items.find((a: { action: string }) => a.action === 'attachment.deleted');
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.visibility).toBe('audit');
    expect(auditEntry.actor.id).toBe(member1Id);

    const member2Feed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(member2Token));
    expect(member2Feed.body.data.items.some((a: { action: string }) => a.action === 'attachment.deleted')).toBe(false);
    expect(member2Feed.body.data.items.some((a: { action: string }) => a.action === 'task.created')).toBe(true);

    const member1Feed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(member1Token));
    expect(member1Feed.body.data.items.some((a: { action: string }) => a.action === 'attachment.deleted')).toBe(true);

    const projectFeed = await request(app).get(`/api/v1/projects/${p1Id}/activity?limit=100`).set(auth(member2Token));
    expect(projectFeed.body.data.items.some((a: { action: string }) => a.action === 'attachment.deleted')).toBe(false);
  });

  it('supports actorId, action and projectId filters with member scoping', async () => {
    const byAction = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?action=task.created&limit=100`).set(auth(ownerToken));
    expect(byAction.body.data.items.length).toBeGreaterThan(0);
    expect(byAction.body.data.items.every((a: { action: string }) => a.action === 'task.created')).toBe(true);

    const byActor = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?actorId=${member1Id}&limit=100`).set(auth(ownerToken));
    expect(byActor.body.data.items.every((a: { actor: { id: string } }) => a.actor.id === member1Id)).toBe(true);

    const byProject = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?projectId=${p2Id}&limit=100`).set(auth(ownerToken));
    expect(byProject.body.data.items.every((a: { projectId: string }) => a.projectId === p2Id)).toBe(true);

    const memberScoped = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?projectId=${p2Id}&limit=100`).set(auth(member1Token));
    expect(memberScoped.body.data.items).toHaveLength(0);
  });
});

describe('avatar upload (BUG-9)', () => {
  it('uploads, serves, rejects non-images and removes avatars', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    const up = await request(app).post('/api/v1/auth/me/avatar').set(auth(member1Token))
      .attach('file', png, { filename: 'avatar.png', contentType: 'image/png' });
    expect(up.status).toBe(200);
    expect(up.body.data.avatarUrl).toMatch(/^\/uploads\/avatars\//);
    const avatarUrl = up.body.data.avatarUrl as string;

    const served = await request(app).get(avatarUrl);
    expect(served.status).toBe(200);

    const bad = await request(app).post('/api/v1/auth/me/avatar').set(auth(member1Token))
      .attach('file', Buffer.from('not an image'), { filename: 'x.txt', contentType: 'text/plain' });
    expect(bad.status).toBe(400);

    const removed = await request(app).delete('/api/v1/auth/me/avatar').set(auth(member1Token));
    expect(removed.status).toBe(200);
    expect(removed.body.data.avatarUrl).toBeNull();
    const gone = await request(app).get(avatarUrl);
    expect(gone.status).toBe(404);
  });
});

describe('archived projects are read-only (IMP-2)', () => {
  it('rejects mutations while archived; Admin+ unarchives', async () => {
    const archive = await request(app).post(`/api/v1/projects/${p1Id}/archive`).set(auth(ownerToken));
    expect(archive.status).toBe(200);
    expect(archive.body.data.status).toBe('archived');

    const create = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken)).send({ title: 'Nope' });
    expect(create.status).toBe(403);
    expect(create.body.error.message).toContain('archived');
    const move = await request(app).patch(`/api/v1/tasks/${t1Id}/move`).set(auth(member1Token)).send({ status: 'todo', position: 1 });
    expect(move.status).toBe(403);
    const comment = await request(app).post(`/api/v1/tasks/${t1Id}/comments`).set(auth(ownerToken)).send({ body: 'Nope' });
    expect(comment.status).toBe(403);

    const memberUnarchive = await request(app).patch(`/api/v1/projects/${p1Id}`).set(auth(member1Token)).send({ status: 'active' });
    expect(memberUnarchive.status).toBe(403);
    const unarchive = await request(app).patch(`/api/v1/projects/${p1Id}`).set(auth(ownerToken)).send({ status: 'active' });
    expect(unarchive.status).toBe(200);
    const create2 = await request(app).post(`/api/v1/projects/${p1Id}/tasks`).set(auth(ownerToken)).send({ title: 'Works again' });
    expect(create2.status).toBe(201);

    const ownerFeed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(ownerToken));
    expect(ownerFeed.body.data.items.some((a: { action: string; visibility: string }) => a.action === 'project.archived' && a.visibility === 'audit')).toBe(true);
    const member2Feed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(member2Token));
    expect(member2Feed.body.data.items.some((a: { action: string }) => a.action === 'project.archived')).toBe(false);
  });
});
