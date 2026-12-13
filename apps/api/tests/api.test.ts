// Env must be set BEFORE importing app/env modules.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars';
process.env.CLIENT_URL = 'http://localhost:3000';
for (const k of ['EMAILJS_SERVICE_ID','EMAILJS_PUBLIC_KEY','EMAILJS_PRIVATE_KEY','EMAILJS_TEMPLATE_OTP','EMAILJS_TEMPLATE_INVITE','EMAILJS_TEMPLATE_GENERIC']) delete process.env[k];

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app: import('express').Express;
let mongo: MongoMemoryServer;
const mailLog: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** v2: register emails an OTP (console mail driver logs it in dev/test). */
async function waitForOtp(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const lines = mailLog.filter((l) => l.includes(`To: ${email}`) && /OTP: (\d{6})/.test(l));
    if (lines.length) return /OTP: (\d{6})/.exec(lines[lines.length - 1]!)![1]!;
    await sleep(50);
  }
  throw new Error(`No OTP mail for ${email}`);
}
async function registerAndVerify(name: string, email: string, workspaceName?: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'Password123', workspaceName });
  expect(reg.status).toBe(201);
  expect(reg.body.data).toEqual({ status: 'otp_required', email });
  const otp = await waitForOtp(email);
  return request(app).post('/api/v1/auth/verify-otp').send({ email, otp });
}

function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const found = raw?.find((c) => c.startsWith('refreshToken='));
  if (!found) throw new Error('No refresh cookie in response');
  return found.split(';')[0]!;
}

let ownerToken = '';
let ownerId = '';
let workspaceId = '';
let projectId = '';
let taskId = '';

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { mailLog.push(args.map(String).join(' ')); });
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  const { createApp } = await import('../src/app.js');
  const { initJobs } = await import('../src/jobs/index.js');
  await mongoose.connect(mongo.getUri());
  initJobs();
  app = createApp();
}, 60000);

afterAll(async () => {
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('health', () => {
  it('GET /health ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('auth', () => {
  it('registers via OTP, then verify-otp returns tokens + cookie and creates workspace', async () => {
    const res = await registerAndVerify('Owner One', 'owner@a.dev', 'Alpha Team');
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    ownerToken = res.body.data.accessToken;
    ownerId = res.body.data.user.id;
    expect(refreshCookie(res)).toContain('refreshToken=');
    const ws = await request(app).get('/api/v1/workspaces').set('Authorization', `Bearer ${ownerToken}`);
    expect(ws.body.data).toHaveLength(1);
    workspaceId = ws.body.data[0].id;
    expect(ws.body.data[0].myRole).toBe('owner');
  });

  it('logs in', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'owner@a.dev', password: 'Password123' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('owner@a.dev');
  });

  it('rotates refresh token; concurrent duplicate gets grace, replay after that revokes family', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'owner@a.dev', password: 'Password123' });
    const cookie1 = refreshCookie(login);
    const first = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    expect(first.status).toBe(200);
    const cookie2 = refreshCookie(first);
    expect(cookie2).not.toBe(cookie1);
    // Concurrent duplicate presenting the just-rotated token once -> grace,
    // not a logout (StrictMode / parallel-401 race).
    const duplicate = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    expect(duplicate.status).toBe(200);
    // A second replay of the same old token is genuine reuse -> family revocation.
    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    expect(reuse.status).toBe(401);
    // The rotated token should now also be revoked
    const after = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie2);
    expect(after.status).toBe(401);
  });

  it('concurrent refresh with the same cookie: both succeed, session survives', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'owner@a.dev', password: 'Password123' });
    const cookie = refreshCookie(login);
    const [a, b] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    // The winning rotation's cookie still works afterwards.
    const next = await request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(a));
    expect(next.status).toBe(200);
  });
});

describe('projects & tasks', () => {
  it('creates project and task', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'owner@a.dev', password: 'Password123' });
    ownerToken = login.body.data.accessToken;
    const p = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Launch Site' });
    expect(p.status).toBe(201);
    projectId = p.body.data.id;
    const t = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set('Authorization', `Bearer ${ownerToken}`).send({ title: 'First task', assigneeIds: [ownerId], subtasks: [{ title: 'Step one' }] });
    expect(t.status).toBe(201);
    taskId = t.body.data.id;
    expect(t.body.data.status).toBe('todo');
    expect(t.body.data.subtasks).toHaveLength(1);
  });

  it('moves task changing status and position', async () => {
    const res = await request(app).patch(`/api/v1/tasks/${taskId}/move`).set('Authorization', `Bearer ${ownerToken}`).send({ status: 'in-progress', position: 500 });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('in-progress');
    expect(res.body.data.position).toBe(500);
  });

  it('updates subtask done state', async () => {
    const got = await request(app).get(`/api/v1/tasks/${taskId}`).set('Authorization', `Bearer ${ownerToken}`);
    const subId = got.body.data.subtasks[0].id;
    const res = await request(app).patch(`/api/v1/tasks/${taskId}/subtasks/${subId}`).set('Authorization', `Bearer ${ownerToken}`).send({ done: true });
    expect(res.status).toBe(200);
    expect(res.body.data.subtasks[0].done).toBe(true);
  });

  it('lists tasks and dashboard', async () => {
    const list = await request(app).get(`/api/v1/projects/${projectId}/tasks`).set('Authorization', `Bearer ${ownerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);
    const dash = await request(app).get(`/api/v1/workspaces/${workspaceId}/dashboard`).set('Authorization', `Bearer ${ownerToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.stats.totalTasks).toBe(1);
    expect(dash.body.data.stats.activeProjects).toBe(1);
  });

  it('board search narrows by exact title and substring (no $text OR tokens)', async () => {
    for (const title of ['Deploy landing page', 'Deploy api service', 'Write release notes']) {
      const res = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set('Authorization', `Bearer ${ownerToken}`).send({ title });
      expect(res.status).toBe(201);
    }
    const exact = await request(app).get(`/api/v1/projects/${projectId}/tasks`).query({ search: 'Deploy landing page' }).set('Authorization', `Bearer ${ownerToken}`);
    expect(exact.status).toBe(200);
    expect(exact.body.data.items.map((t: { title: string }) => t.title)).toEqual(['Deploy landing page']);
    const substring = await request(app).get(`/api/v1/projects/${projectId}/tasks`).query({ search: 'deploy' }).set('Authorization', `Bearer ${ownerToken}`);
    expect(substring.body.data.items).toHaveLength(2);
    // Regex metacharacters in the query are literal, not a pattern/error.
    const meta = await request(app).get(`/api/v1/projects/${projectId}/tasks`).query({ search: 'Deploy [' }).set('Authorization', `Bearer ${ownerToken}`);
    expect(meta.status).toBe(200);
    expect(meta.body.data.items).toHaveLength(0);
  });
});

describe('tenant isolation & RBAC', () => {
  let memberToken = '';
  let memberId = '';

  it('invites and accepts invite', async () => {
    const reg = await registerAndVerify('Member Two', 'member@b.dev');
    expect(reg.status).toBe(200);
    memberToken = reg.body.data.accessToken;
    memberId = reg.body.data.user.id;

    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set('Authorization', `Bearer ${ownerToken}`).send({ email: 'member@b.dev', role: 'member' });
    expect(inv.status).toBe(201);

    // Read raw token from DB via invite hash is not possible; fetch via Invite model + known flow:
    // Instead, create invite token through service-level access: query pending invite and
    // use the token captured by monkey-reading mail queue is complex — use direct model trick:
    // We re-issue by reading the Invite doc and generating acceptance through a fresh invite
    // created with a known token hash.
    const { Invite } = await import('../src/models/Invite.js');
    const { sha256, randomToken } = await import('../src/utils/helpers.js');
    const raw = randomToken();
    await Invite.updateOne({ _id: inv.body.data.id }, { tokenHash: sha256(raw) });
    const accept = await request(app).post('/api/v1/invites/accept').set('Authorization', `Bearer ${memberToken}`).send({ token: raw });
    expect(accept.status).toBe(200);
    expect(accept.body.data.myRole).toBe('member');
    // IMP-4 v2: Members only access projects they belong to — add the
    // member to the project so the comment tests below can run.
    const add = await request(app).patch(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${ownerToken}`).send({ memberIds: [ownerId, memberId] });
    expect(add.status).toBe(200);
    expect(add.body.data.memberIds).toContain(memberId);
  });

  it('member cannot delete project or invite others', async () => {
    const del = await request(app).delete(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${memberToken}`);
    expect(del.status).toBe(403);
    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set('Authorization', `Bearer ${memberToken}`).send({ email: 'x@y.dev' });
    expect(inv.status).toBe(403);
  });

  it('outsider cannot access workspace/project/task', async () => {
    const reg = await registerAndVerify('Outsider', 'out@c.dev', 'Other WS');
    const outToken = reg.body.data.accessToken;
    const wsRes = await request(app).get(`/api/v1/workspaces/${workspaceId}`).set('Authorization', `Bearer ${outToken}`);
    expect([403, 404]).toContain(wsRes.status);
    const projRes = await request(app).get(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${outToken}`);
    expect([403, 404]).toContain(projRes.status);
    const taskRes = await request(app).get(`/api/v1/tasks/${taskId}`).set('Authorization', `Bearer ${outToken}`);
    expect([403, 404]).toContain(taskRes.status);
  });

  it('comment creates notification for assignee', async () => {
    const before = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${ownerToken}`);
    const c = await request(app).post(`/api/v1/tasks/${taskId}/comments`).set('Authorization', `Bearer ${memberToken}`).send({ body: 'Looks good, shipping today' });
    expect(c.status).toBe(201);
    const after = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${ownerToken}`);
    expect(after.body.data.count).toBeGreaterThan(before.body.data.count);
    const list = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${ownerToken}`);
    expect(list.body.data.items.length).toBeGreaterThan(0);
    void memberId;
  });

  it('mention comment notifies mentioned user', async () => {
    const before = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${memberToken}`);
    // IMP-7: mentions are identity-bound via mentionUserIds.
    const c = await request(app).post(`/api/v1/tasks/${taskId}/comments`).set('Authorization', `Bearer ${ownerToken}`).send({ body: '@Member Two please review', mentionUserIds: [memberId] });
    expect(c.status).toBe(201);
    expect(c.body.data.mentions).toContain(memberId);
    const after = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${memberToken}`);
    expect(after.body.data.count).toBeGreaterThan(before.body.data.count);
  });
});
