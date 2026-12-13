// Env must be set BEFORE importing app/env modules.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
process.env.CLIENT_URL = 'http://localhost:3000';
for (const k of ['EMAILJS_SERVICE_ID','EMAILJS_PUBLIC_KEY','EMAILJS_PRIVATE_KEY','EMAILJS_TEMPLATE_OTP','EMAILJS_TEMPLATE_INVITE','EMAILJS_TEMPLATE_GENERIC']) delete process.env[k];
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app: import('express').Express;
let mongo: MongoMemoryServer;
const mailLog: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function waitForOtp(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const lines = mailLog.filter((l) => l.includes(`To: ${email}`) && /OTP: (\d{6})/.test(l));
    if (lines.length) return /OTP: (\d{6})/.exec(lines[lines.length - 1]!)![1]!;
    await sleep(50);
  }
  throw new Error(`No OTP mail for ${email}`);
}
const wrongCodeFor = (code: string) => (code === '000000' ? '000001' : '000000');

async function registerRaw(name: string, email: string, workspaceName?: string, password = 'Password123') {
  return request(app).post('/api/v1/auth/register').send({ name, email, password, workspaceName });
}
async function registerAndVerify(name: string, email: string, workspaceName?: string) {
  const reg = await registerRaw(name, email, workspaceName);
  expect(reg.status).toBe(201);
  const otp = await waitForOtp(email);
  const res = await request(app).post('/api/v1/auth/verify-otp').send({ email, otp });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken as string, id: res.body.data.user.id as string, res };
}
async function backdateOtpLastSent(email: string) {
  const { User } = await import('../src/models/User.js');
  await User.updateOne({ email }, { otpLastSentAt: new Date(Date.now() - 61_000) });
}

let ownerToken = '';
let ownerId = '';
let workspaceId = '';
let legacyToken = '';
let legacyId = '';
let projectId = '';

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
  const { setPaymentGatewayForTests } = await import('../src/drivers/payment.js');
  setPaymentGatewayForTests(null);
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongo?.stop();
});

describe('email OTP registration', () => {
  it('register returns otp_required with no tokens/cookie; login blocked until verified', async () => {
    const reg = await registerRaw('V2 Owner', 'owner@v2.dev', 'V2 WS');
    expect(reg.status).toBe(201);
    expect(reg.body.data).toEqual({ status: 'otp_required', email: 'owner@v2.dev' });
    expect(reg.body.data.accessToken).toBeUndefined();
    const cookies = (reg.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
    expect(cookies.some((c) => c.startsWith('refreshToken='))).toBe(false);

    const login = await request(app).post('/api/v1/auth/login').send({ email: 'owner@v2.dev', password: 'Password123' });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('wrong OTP counts attempts; resend inside 60s cooldown is 429 with retryAfterSec', async () => {
    const code = await waitForOtp('owner@v2.dev');
    const wrong = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'owner@v2.dev', otp: wrongCodeFor(code) });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details.attemptsRemaining).toBe(4);

    const resend = await request(app).post('/api/v1/auth/resend-otp').send({ email: 'owner@v2.dev' });
    expect(resend.status).toBe(429);
    expect(resend.body.error.details.retryAfterSec).toBeGreaterThan(0);
    expect(resend.body.error.details.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it('correct OTP activates, returns login payload + cookie, creates parked workspace', async () => {
    const code = await waitForOtp('owner@v2.dev');
    const res = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'owner@v2.dev', otp: code });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.emailVerified).toBe(true);
    ownerToken = res.body.data.accessToken;
    ownerId = res.body.data.user.id;
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies.some((c) => c.startsWith('refreshToken='))).toBe(true);

    const ws = await request(app).get('/api/v1/workspaces').set(auth(ownerToken));
    expect(ws.body.data).toHaveLength(1);
    expect(ws.body.data[0].name).toBe('V2 WS');
    expect(ws.body.data[0].myRole).toBe('owner');
    workspaceId = ws.body.data[0].id;

    const login = await request(app).post('/api/v1/auth/login').send({ email: 'owner@v2.dev', password: 'Password123' });
    expect(login.status).toBe(200);

    const again = await registerRaw('V2 Owner', 'owner@v2.dev');
    expect(again.status).toBe(409);
  });

  it('resend-otp is generic for unknown and verified emails', async () => {
    for (const email of ['nobody@v2.dev', 'owner@v2.dev']) {
      const res = await request(app).post('/api/v1/auth/resend-otp').send({ email });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ status: 'otp_sent' });
    }
  });

  it('attempt limit invalidates the code; resend after cooldown issues a working one', async () => {
    await registerRaw('Attempt User', 'attempts@v2.dev');
    const code = await waitForOtp('attempts@v2.dev');
    for (let i = 0; i < 5; i++) {
      const res = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'attempts@v2.dev', otp: wrongCodeFor(code) });
      expect(res.status).toBe(400);
      if (i === 4) expect(res.body.error.message).toContain('Too many incorrect attempts');
    }
    const correct = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'attempts@v2.dev', otp: code });
    expect(correct.status).toBe(400);

    await backdateOtpLastSent('attempts@v2.dev');
    const resend = await request(app).post('/api/v1/auth/resend-otp').send({ email: 'attempts@v2.dev' });
    expect(resend.status).toBe(200);
    await sleep(150);
    const newCode = await waitForOtp('attempts@v2.dev');
    const verify = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'attempts@v2.dev', otp: newCode });
    expect(verify.status).toBe(200);
  });

  it('expired OTP is rejected with a clear message', async () => {
    await registerRaw('Expiry User', 'expiry@v2.dev');
    const code = await waitForOtp('expiry@v2.dev');
    const { User } = await import('../src/models/User.js');
    await User.updateOne({ email: 'expiry@v2.dev' }, { otpExpiresAt: new Date(Date.now() - 1000) });
    const res = await request(app).post('/api/v1/auth/verify-otp').send({ email: 'expiry@v2.dev', otp: code });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('expired');
  });

  it('re-registering a pending email updates password and resends (after cooldown)', async () => {
    await registerRaw('Re User', 're@v2.dev', undefined, 'FirstPass123');
    await waitForOtp('re@v2.dev');
    await backdateOtpLastSent('re@v2.dev');
    const reg2 = await registerRaw('Re User Two', 're@v2.dev', undefined, 'SecondPass123');
    expect(reg2.status).toBe(201);
    expect(reg2.body.data.status).toBe('otp_required');
    await sleep(150);
    const code = await waitForOtp('re@v2.dev');
    const verify = await request(app).post('/api/v1/auth/verify-otp').send({ email: 're@v2.dev', otp: code });
    expect(verify.status).toBe(200);
    expect(verify.body.data.user.name).toBe('Re User Two');
    const oldLogin = await request(app).post('/api/v1/auth/login').send({ email: 're@v2.dev', password: 'FirstPass123' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post('/api/v1/auth/login').send({ email: 're@v2.dev', password: 'SecondPass123' });
    expect(newLogin.status).toBe(200);
  });

  it('legacy users (emailVerified=false or missing, no pending flag) are never locked out', async () => {
    const { User } = await import('../src/models/User.js');
    const passwordHash = await bcrypt.hash('Password123', 12);
    const legacy = await User.create({ name: 'Legacy User', email: 'legacy@v2.dev', passwordHash, emailVerified: false });
    legacyId = String(legacy._id);
    // Raw insert with neither emailVerified nor registrationPending present.
    await User.collection.insertOne({
      name: 'Ancient User', email: 'ancient@v2.dev', passwordHash,
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    for (const email of ['legacy@v2.dev', 'ancient@v2.dev']) {
      const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'Password123' });
      expect(login.status).toBe(200);
      expect(login.body.data.user.emailVerified).toBe(true);
      if (email === 'legacy@v2.dev') legacyToken = login.body.data.accessToken;
    }
  });

  it('cleanup deletes stale pending users only, never legacy users', async () => {
    const { User } = await import('../src/models/User.js');
    const { deleteStaleUnverifiedUsers } = await import('../src/jobs/index.js');
    await registerRaw('Stale User', 'stale@v2.dev');
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await User.collection.updateOne({ email: 'stale@v2.dev' }, { $set: { createdAt: old } });
    await User.collection.updateOne({ email: 'legacy@v2.dev' }, { $set: { createdAt: old } });
    const deleted = await deleteStaleUnverifiedUsers();
    expect(deleted).toBe(1);
    expect(await User.findOne({ email: 'stale@v2.dev' })).toBeNull();
    expect(await User.findOne({ email: 'legacy@v2.dev' })).toBeTruthy();
  });

  it('invite accept marks the accepting user emailVerified', async () => {
    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken))
      .send({ email: 'legacy@v2.dev', role: 'member' });
    expect(inv.status).toBe(201);
    const { Invite } = await import('../src/models/Invite.js');
    const { sha256, randomToken } = await import('../src/utils/helpers.js');
    const raw = randomToken();
    await Invite.updateOne({ _id: inv.body.data.id }, { tokenHash: sha256(raw) });
    const accept = await request(app).post('/api/v1/invites/accept').set(auth(legacyToken)).send({ token: raw });
    expect(accept.status).toBe(200);
    const { User } = await import('../src/models/User.js');
    const user = await User.findById(legacyId);
    expect(user?.emailVerified).toBe(true);
  });
});

describe('due date validation', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  let taskId = '';

  beforeAll(async () => {
    const p = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken))
      .send({ name: 'V2 Project', memberIds: [legacyId] });
    expect(p.status).toBe(201);
    projectId = p.body.data.id;
  });

  it('rejects past and invalid due dates on create; allows today (UTC)', async () => {
    const past = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set(auth(ownerToken))
      .send({ title: 'Past task', dueDate: new Date(Date.now() - dayMs).toISOString() });
    expect(past.status).toBe(400);
    expect(past.body.error.message).toContain('past');

    const invalid = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set(auth(ownerToken))
      .send({ title: 'Invalid date task', dueDate: 'next friday-ish' });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(invalid.body)).toContain('Invalid date');

    const today = new Date().toISOString().slice(0, 10);
    const okRes = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set(auth(ownerToken))
      .send({ title: 'Due today', dueDate: today, assigneeIds: [legacyId] });
    expect(okRes.status).toBe(201);
    taskId = okRes.body.data.id;
  });

  it('legacy past due date survives unrelated edits; changing to a past date is rejected', async () => {
    const { Task } = await import('../src/models/Task.js');
    const legacyDue = new Date(Date.now() - 3 * dayMs);
    await Task.updateOne({ _id: taskId }, { dueDate: legacyDue });

    const rename = await request(app).patch(`/api/v1/tasks/${taskId}`).set(auth(ownerToken)).send({ title: 'Renamed legacy' });
    expect(rename.status).toBe(200);

    const sameDay = await request(app).patch(`/api/v1/tasks/${taskId}`).set(auth(ownerToken))
      .send({ dueDate: legacyDue.toISOString().slice(0, 10) });
    expect(sameDay.status).toBe(200);

    const changeToPast = await request(app).patch(`/api/v1/tasks/${taskId}`).set(auth(ownerToken))
      .send({ dueDate: new Date(Date.now() - dayMs).toISOString() });
    expect(changeToPast.status).toBe(400);
    expect(changeToPast.body.error.message).toContain('past');

    const future = await request(app).patch(`/api/v1/tasks/${taskId}`).set(auth(ownerToken))
      .send({ dueDate: new Date(Date.now() + 2 * dayMs).toISOString() });
    expect(future.status).toBe(200);
  });
});

describe('completion history', () => {
  it('complete by A, reopen, complete by B: stamp=B, full history, activity actions', async () => {
    const created = await request(app).post(`/api/v1/projects/${projectId}/tasks`).set(auth(ownerToken))
      .send({ title: 'History task', assigneeIds: [legacyId] });
    const taskId = created.body.data.id;
    expect(created.body.data.completionHistory).toEqual([]);

    const done1 = await request(app).patch(`/api/v1/tasks/${taskId}/move`).set(auth(ownerToken)).send({ status: 'done', position: 100 });
    expect(done1.body.data.completedBy.id).toBe(ownerId);
    expect(done1.body.data.completionHistory).toHaveLength(1);
    expect(done1.body.data.completionHistory[0]).toMatchObject({ action: 'completed', by: { id: ownerId, name: 'V2 Owner' } });

    const reopened = await request(app).patch(`/api/v1/tasks/${taskId}/move`).set(auth(ownerToken)).send({ status: 'todo', position: 100 });
    expect(reopened.body.data.completedBy).toBeNull();
    expect(reopened.body.data.completionHistory.map((h: { action: string }) => h.action)).toEqual(['completed', 'reopened']);

    const done2 = await request(app).patch(`/api/v1/tasks/${taskId}`).set(auth(legacyToken)).send({ status: 'done' });
    expect(done2.status).toBe(200);
    expect(done2.body.data.completedBy.id).toBe(legacyId);
    expect(done2.body.data.completionHistory.map((h: { action: string }) => h.action))
      .toEqual(['completed', 'reopened', 'completed']);
    expect(done2.body.data.completionHistory[2].by).toMatchObject({ id: legacyId, name: 'Legacy User' });

    const feed = await request(app).get(`/api/v1/workspaces/${workspaceId}/activity?limit=100`).set(auth(ownerToken));
    const actions = feed.body.data.items.filter((a: { taskId?: string }) => a.taskId === taskId).map((a: { action: string }) => a.action);
    expect(actions).toContain('task.completed');
    expect(actions).toContain('task.reopened');
  });
});

describe('assignee DTO (legacy project)', () => {
  it('creator missing from members array still gets real name/email in get + list', async () => {
    const { Project } = await import('../src/models/Project.js');
    const legacyProject = await Project.create({
      workspace: workspaceId, name: 'Legacy Project', members: [legacyId], createdBy: ownerId,
    });
    const got = await request(app).get(`/api/v1/projects/${String(legacyProject._id)}`).set(auth(ownerToken));
    expect(got.status).toBe(200);
    for (const m of got.body.data.members) {
      expect(m.name).toBeTruthy();
      expect(m.email).toBeTruthy();
    }
    const creator = got.body.data.members.find((m: { id: string }) => m.id === ownerId);
    expect(creator).toMatchObject({ name: 'V2 Owner', email: 'owner@v2.dev' });

    const list = await request(app).get(`/api/v1/workspaces/${workspaceId}/projects`).set(auth(ownerToken));
    const listed = list.body.data.items.find((p: { id: string }) => p.id === String(legacyProject._id));
    expect(listed.members.every((m: { name: string; email: string }) => m.name && m.email)).toBe(true);
  });
});

describe('billing', () => {
  const KEY_SECRET = 'test_key_secret';
  const WEBHOOK_SECRET = 'test_webhook_secret';
  let orderSeq = 0;

  it('GET billing shows starter plan/limits/usage; checkout 503 when unconfigured', async () => {
    const res = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(legacyToken));
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBe('starter');
    expect(res.body.data.planStatus).toBe('active');
    expect(res.body.data.limits).toEqual({ projects: 3, members: 5 });
    expect(res.body.data.usage.members).toBe(2);
    expect(res.body.data.razorpayConfigured).toBe(false);
    expect(res.body.data.keyId).toBeNull();
    expect(res.body.data.priceInrPaise).toBe(64900);

    const checkout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(ownerToken)).send({ plan: 'pro' });
    expect(checkout.status).toBe(503);
    expect(checkout.body.error.code).toBe('BILLING_NOT_CONFIGURED');
  });

  it('starter limits: 4th project 402, invite at 5 members 402, accept at 5 members 402', async () => {
    const limitOwner = await registerAndVerify('Limit Owner', 'limit@v2.dev', 'Limit WS');
    const wsRes = await request(app).get('/api/v1/workspaces').set(auth(limitOwner.token));
    const limitWs = wsRes.body.data[0].id as string;

    for (let i = 1; i <= 3; i++) {
      const p = await request(app).post(`/api/v1/workspaces/${limitWs}/projects`).set(auth(limitOwner.token)).send({ name: `Limit Project ${i}` });
      expect(p.status).toBe(201);
    }
    const fourth = await request(app).post(`/api/v1/workspaces/${limitWs}/projects`).set(auth(limitOwner.token)).send({ name: 'One Too Many' });
    expect(fourth.status).toBe(402);
    expect(fourth.body.error.code).toBe('PLAN_LIMIT');

    // Fill to 4 members directly, invite (allowed), then fill to 5.
    const { User } = await import('../src/models/User.js');
    const { WorkspaceMember } = await import('../src/models/WorkspaceMember.js');
    const passwordHash = await bcrypt.hash('Password123', 4);
    for (let i = 0; i < 3; i++) {
      const u = await User.create({ name: `Filler ${i}`, email: `filler${i}@v2.dev`, passwordHash, emailVerified: true });
      await WorkspaceMember.create({ workspace: limitWs, user: u._id, role: 'member' });
    }
    const invite = await request(app).post(`/api/v1/workspaces/${limitWs}/invites`).set(auth(limitOwner.token))
      .send({ email: 'joiner@v2.dev', role: 'member' });
    expect(invite.status).toBe(201);

    const fifth = await User.create({ name: 'Filler 3', email: 'filler3@v2.dev', passwordHash, emailVerified: true });
    await WorkspaceMember.create({ workspace: limitWs, user: fifth._id, role: 'member' });

    const inviteAtLimit = await request(app).post(`/api/v1/workspaces/${limitWs}/invites`).set(auth(limitOwner.token))
      .send({ email: 'another@v2.dev', role: 'member' });
    expect(inviteAtLimit.status).toBe(402);
    expect(inviteAtLimit.body.error.code).toBe('PLAN_LIMIT');

    const joiner = await registerAndVerify('Joiner', 'joiner@v2.dev');
    const { Invite } = await import('../src/models/Invite.js');
    const { sha256, randomToken } = await import('../src/utils/helpers.js');
    const raw = randomToken();
    await Invite.updateOne({ _id: invite.body.data.id }, { tokenHash: sha256(raw) });
    const accept = await request(app).post('/api/v1/invites/accept').set(auth(joiner.token)).send({ token: raw });
    expect(accept.status).toBe(402);
    expect(accept.body.error.code).toBe('PLAN_LIMIT');

    // Stash for the upgrade tests below.
    (globalThis as Record<string, unknown>).__limitWs = limitWs;
    (globalThis as Record<string, unknown>).__limitOwnerToken = limitOwner.token;
  });

  it('checkout (owner only) + signature verify upgrades to pro; invalid signature 400', async () => {
    const { RazorpayGateway, setPaymentGatewayForTests } = await import('../src/drivers/payment.js');
    const gateway = new RazorpayGateway('rzp_test_key', KEY_SECRET, WEBHOOK_SECRET);
    gateway.createOrder = async (amount: number, currency: string) => ({ id: `order_test_${++orderSeq}`, amount, currency });
    setPaymentGatewayForTests(gateway);

    const memberCheckout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(legacyToken)).send({ plan: 'pro' });
    expect(memberCheckout.status).toBe(403);

    const billingBefore = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(ownerToken));
    const checkout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(ownerToken)).send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    expect(checkout.body.data.amount).toBe(64900 * billingBefore.body.data.memberCountForPricing);
    expect(checkout.body.data.currency).toBe('INR');
    expect(checkout.body.data.keyId).toBe('rzp_test_key');
    const orderId = checkout.body.data.orderId as string;

    const badVerify = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/verify`)
      .set(auth(ownerToken))
      .send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_123', razorpay_signature: 'deadbeef' });
    expect(badVerify.status).toBe(400);

    const signature = crypto.createHmac('sha256', KEY_SECRET).update(`${orderId}|pay_123`).digest('hex');
    const verify = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/verify`)
      .set(auth(ownerToken))
      .send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_123', razorpay_signature: signature });
    expect(verify.status).toBe(200);
    expect(verify.body.data.plan).toBe('pro');
    expect(verify.body.data.limits).toEqual({ projects: null, members: null });
    const periodEnd = new Date(verify.body.data.currentPeriodEnd).getTime();
    expect(periodEnd).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    expect(verify.body.data.payments[0]).toMatchObject({ razorpayOrderId: orderId, status: 'paid', razorpayPaymentId: 'pay_123' });

    // Idempotent re-verify does not extend the period again.
    const again = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/verify`)
      .set(auth(ownerToken))
      .send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_123', razorpay_signature: signature });
    expect(again.status).toBe(200);
    expect(again.body.data.currentPeriodEnd).toBe(verify.body.data.currentPeriodEnd);
  });

  it('webhook upgrades the limit workspace, is idempotent, rejects bad signatures, marks failures', async () => {
    const limitWs = (globalThis as Record<string, unknown>).__limitWs as string;
    const limitOwnerToken = (globalThis as Record<string, unknown>).__limitOwnerToken as string;
    const checkout = await request(app).post(`/api/v1/workspaces/${limitWs}/billing/checkout`)
      .set(auth(limitOwnerToken)).send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    expect(checkout.body.data.amount).toBe(64900 * 5);
    const orderId = checkout.body.data.orderId as string;

    const payload = JSON.stringify({
      event: 'payment.captured', created_at: 1765000000,
      payload: { payment: { entity: { id: 'pay_wh_1', order_id: orderId } } },
    });
    const sign = (body: string) => crypto.createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');

    const bad = await request(app).post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json').set('x-razorpay-signature', 'nope')
      .set('x-razorpay-event-id', 'evt_bad').send(payload);
    expect(bad.status).toBe(400);

    const okRes = await request(app).post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json').set('x-razorpay-signature', sign(payload))
      .set('x-razorpay-event-id', 'evt_1').send(payload);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data).toEqual({ received: true, duplicate: false });

    const billing1 = await request(app).get(`/api/v1/workspaces/${limitWs}/billing`).set(auth(limitOwnerToken));
    expect(billing1.body.data.plan).toBe('pro');

    const dup = await request(app).post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json').set('x-razorpay-signature', sign(payload))
      .set('x-razorpay-event-id', 'evt_1').send(payload);
    expect(dup.status).toBe(200);
    expect(dup.body.data).toEqual({ received: true, duplicate: true });
    const billing2 = await request(app).get(`/api/v1/workspaces/${limitWs}/billing`).set(auth(limitOwnerToken));
    expect(billing2.body.data.currentPeriodEnd).toBe(billing1.body.data.currentPeriodEnd);

    // Pro removes the project cap.
    const fourth = await request(app).post(`/api/v1/workspaces/${limitWs}/projects`).set(auth(limitOwnerToken)).send({ name: 'Now Allowed' });
    expect(fourth.status).toBe(201);

    // payment.failed marks the payment failed without downgrading.
    const checkout2 = await request(app).post(`/api/v1/workspaces/${limitWs}/billing/checkout`)
      .set(auth(limitOwnerToken)).send({ plan: 'pro' });
    const failPayload = JSON.stringify({
      event: 'payment.failed', created_at: 1765000100,
      payload: { payment: { entity: { id: 'pay_wh_2', order_id: checkout2.body.data.orderId } } },
    });
    const failRes = await request(app).post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json').set('x-razorpay-signature', sign(failPayload))
      .set('x-razorpay-event-id', 'evt_2').send(failPayload);
    expect(failRes.status).toBe(200);
    const billing3 = await request(app).get(`/api/v1/workspaces/${limitWs}/billing`).set(auth(limitOwnerToken));
    expect(billing3.body.data.plan).toBe('pro');
    expect(billing3.body.data.payments[0].status).toBe('failed');
  });

  it('cancel keeps pro until period end, then lazy-downgrades to starter', async () => {
    const cancel = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/cancel`).set(auth(ownerToken));
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.plan).toBe('pro');
    expect(cancel.body.data.planStatus).toBe('cancel_at_period_end');

    const { Workspace } = await import('../src/models/Workspace.js');
    await Workspace.updateOne({ _id: workspaceId }, { currentPeriodEnd: new Date(Date.now() - 1000) });
    const after = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(ownerToken));
    expect(after.body.data.plan).toBe('starter');
    expect(after.body.data.planStatus).toBe('active');
    expect(after.body.data.currentPeriodEnd).toBeNull();
  });
});

describe('socket emissions (Team page / billing live refresh)', () => {
  it('invite create/revoke/accept, role change, member remove and billing cancel emit to the workspace room', async () => {
    const { setIO } = await import('../src/sockets/index.js');
    const calls: { room: string; event: string; payload: Record<string, unknown> }[] = [];
    setIO({
      to: (room: string) => ({
        emit: (event: string, payload: Record<string, unknown>) => { calls.push({ room, event, payload }); },
      }),
    } as never);
    const eventsFor = (wsId: string) => calls.filter((c) => c.room === `workspace:${wsId}`).map((c) => c.event);
    try {
      // Invite created -> invite:created (actor's room included: whole-room emit)
      const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken))
        .send({ email: 'sock@v2.dev', role: 'member' });
      expect(inv.status).toBe(201);
      expect(eventsFor(workspaceId)).toContain('invite:created');
      const created = calls.find((c) => c.event === 'invite:created');
      expect(created?.payload).toMatchObject({ workspaceId, inviteId: inv.body.data.id });

      // Invite revoked -> invite:revoked
      const revoke = await request(app).delete(`/api/v1/workspaces/${workspaceId}/invites/${inv.body.data.id}`).set(auth(ownerToken));
      expect(revoke.status).toBe(200);
      expect(eventsFor(workspaceId)).toContain('invite:revoked');

      // Invite accepted -> member:joined + invite:accepted
      const inv2 = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(ownerToken))
        .send({ email: 'sock2@v2.dev', role: 'member' });
      const sock2 = await registerAndVerify('Sock Two', 'sock2@v2.dev');
      const { Invite } = await import('../src/models/Invite.js');
      const { sha256, randomToken } = await import('../src/utils/helpers.js');
      const raw = randomToken();
      await Invite.updateOne({ _id: inv2.body.data.id }, { tokenHash: sha256(raw) });
      const accept = await request(app).post('/api/v1/invites/accept').set(auth(sock2.token)).send({ token: raw });
      expect(accept.status).toBe(200);
      expect(eventsFor(workspaceId)).toContain('member:joined');
      expect(eventsFor(workspaceId)).toContain('invite:accepted');

      // Role change -> member:updated with memberId+role; remove -> member:removed
      const members = await request(app).get(`/api/v1/workspaces/${workspaceId}/members`).set(auth(ownerToken));
      const sock2Member = members.body.data.find((m: { userId: string }) => m.userId === sock2.id);
      const roleChange = await request(app).patch(`/api/v1/workspaces/${workspaceId}/members/${sock2Member.id}`)
        .set(auth(ownerToken)).send({ role: 'admin' });
      expect(roleChange.status).toBe(200);
      const updated = calls.find((c) => c.event === 'member:updated');
      expect(updated?.payload).toMatchObject({ workspaceId, userId: sock2.id, memberId: sock2Member.id, role: 'admin' });

      const remove = await request(app).delete(`/api/v1/workspaces/${workspaceId}/members/${sock2Member.id}`).set(auth(ownerToken));
      expect(remove.status).toBe(200);
      expect(eventsFor(workspaceId)).toContain('member:removed');

      // Billing change (cancel on the pro limit workspace) -> billing:updated
      const limitWs = (globalThis as Record<string, unknown>).__limitWs as string;
      const limitOwnerToken = (globalThis as Record<string, unknown>).__limitOwnerToken as string;
      const cancel = await request(app).post(`/api/v1/workspaces/${limitWs}/billing/cancel`).set(auth(limitOwnerToken));
      expect(cancel.status).toBe(200);
      const billingEvent = calls.find((c) => c.event === 'billing:updated' && c.room === `workspace:${limitWs}`);
      expect(billingEvent?.payload).toMatchObject({ workspaceId: limitWs, plan: 'pro', planStatus: 'cancel_at_period_end' });
    } finally {
      setIO(null as never);
    }
  });
});

describe('socket emissions (full-page stale-data audit)', () => {
  it('workspace create/delete, profile, notification read, invite expiry and audit-activity entitlement emit correctly', async () => {
    const { setIO } = await import('../src/sockets/index.js');
    const calls: { room: string; event: string; payload: Record<string, unknown> }[] = [];
    setIO({
      to: (room: string) => ({
        emit: (event: string, payload: Record<string, unknown>) => { calls.push({ room, event, payload }); },
      }),
    } as never);
    const has = (room: string, event: string) => calls.some((c) => c.room === room && c.event === event);
    try {
      // Workspace created -> creator's user room (switcher/onboarding).
      // Owner's first workspace is Starter after the cancel test; the
      // free-workspace guard caps owned Starter workspaces at two.
      const { Workspace: WsModel } = await import('../src/models/Workspace.js');
      await WsModel.updateOne({ _id: workspaceId }, { plan: 'pro', planStatus: 'active', currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
      const ws = await request(app).post('/api/v1/workspaces').set(auth(ownerToken)).send({ name: 'Socket WS' });
      expect(ws.status).toBe(201);
      expect(has(`user:${ownerId}`, 'workspace:created')).toBe(true);

      // Profile rename -> user room + workspace rooms (header/member lists)
      const me = await request(app).patch('/api/v1/auth/me').set(auth(ownerToken)).send({ name: 'V2 Owner Renamed' });
      expect(me.status).toBe(200);
      expect(has(`user:${ownerId}`, 'user:updated')).toBe(true);
      expect(has(`workspace:${workspaceId}`, 'user:updated')).toBe(true);
      await request(app).patch('/api/v1/auth/me').set(auth(ownerToken)).send({ name: 'V2 Owner' });

      // Notification read + read-all -> same user's room (cross-tab badge sync)
      const { Notification } = await import('../src/models/Notification.js');
      const n = await Notification.create({ user: ownerId, workspace: workspaceId, type: 'workspace', title: 'Hi', body: 'x' });
      const read = await request(app).patch(`/api/v1/notifications/${String(n._id)}/read`).set(auth(ownerToken));
      expect(read.status).toBe(200);
      expect(has(`user:${ownerId}`, 'notification:read')).toBe(true);
      const readAll = await request(app).post('/api/v1/notifications/read-all').set(auth(ownerToken));
      expect(readAll.status).toBe(200);
      expect(has(`user:${ownerId}`, 'notifications:read-all')).toBe(true);

      // Invite expiry sweep -> invite:expired to the workspace room
      const { Invite } = await import('../src/models/Invite.js');
      const { sha256, randomToken } = await import('../src/utils/helpers.js');
      const staleInvite = await Invite.create({
        workspace: workspaceId, email: 'stale-invite@v2.dev', role: 'member',
        tokenHash: sha256(randomToken()), status: 'pending', invitedBy: ownerId,
        expiresAt: new Date(Date.now() - 1000),
      });
      const { expireStaleInvites } = await import('../src/jobs/index.js');
      expect(await expireStaleInvites()).toBe(1);
      expect(has(`workspace:${workspaceId}`, 'invite:expired')).toBe(true);
      expect((await Invite.findById(staleInvite._id))?.status).toBe('expired');

      // Audit activity: emitted to actor + Owner/Admin user rooms ONLY —
      // a plain Member (legacy user) must receive nothing, and no workspace-room broadcast.
      calls.length = 0;
      const { logActivity } = await import('../src/services/activityService.js');
      await logActivity({
        workspaceId, actorId: ownerId, action: 'member.removed',
        message: 'audit test', visibility: 'audit',
      });
      expect(has(`user:${ownerId}`, 'activity:new')).toBe(true);
      expect(has(`user:${legacyId}`, 'activity:new')).toBe(false);
      expect(has(`workspace:${workspaceId}`, 'activity:new')).toBe(false);

      // Workspace-level project activity still broadcasts to the whole room.
      calls.length = 0;
      await logActivity({ workspaceId, actorId: ownerId, action: 'member.joined', message: 'joined' });
      expect(has(`workspace:${workspaceId}`, 'activity:new')).toBe(true);

      // Workspace deleted -> workspace room + every member's user room
      const del = await request(app).delete(`/api/v1/workspaces/${ws.body.data.id}`).set(auth(ownerToken));
      expect(del.status).toBe(200);
      expect(has(`workspace:${ws.body.data.id}`, 'workspace:deleted')).toBe(true);
      expect(has(`user:${ownerId}`, 'workspace:deleted')).toBe(true);
    } finally {
      setIO(null as never);
    }
  });
});
describe('assignees must be project members (picker add-to-project flow)', () => {
  it('direct assignment of a workspace member outside the project is rejected; add-then-assign works; Member cannot add', async () => {
    const { User } = await import('../src/models/User.js');
    const { WorkspaceMember } = await import('../src/models/WorkspaceMember.js');
    const passwordHash = await bcrypt.hash('Password123', 4);
    const outsider = await User.create({ name: 'Tejas Outsider', email: 'tejas@v2.dev', passwordHash, emailVerified: true });
    const outsiderId = String(outsider._id);
    await WorkspaceMember.create({ workspace: workspaceId, user: outsider._id, role: 'member' });

    // projectId members: owner + legacy. Tejas is workspace-only.
    const direct = await request(app).post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ownerToken)).send({ title: 'Direct assign', assigneeIds: [outsiderId] });
    expect(direct.status).toBe(400);
    expect(direct.body.error.message).toMatch(/project members/i);

    const existing = await request(app).post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ownerToken)).send({ title: 'Reassign target', assigneeIds: [legacyId] });
    expect(existing.status).toBe(201);
    const badReassign = await request(app).patch(`/api/v1/tasks/${existing.body.data.id}`)
      .set(auth(ownerToken)).send({ assigneeIds: [legacyId, outsiderId] });
    expect(badReassign.status).toBe(400);

    // A Member cannot manage project members (the picker's Add action is Admin+).
    const memberAdd = await request(app).patch(`/api/v1/projects/${projectId}`)
      .set(auth(legacyToken)).send({ memberIds: [ownerId, legacyId, outsiderId] });
    expect(memberAdd.status).toBe(403);

    // Admin adds to project (picker flow), then assignment is legal.
    const add = await request(app).patch(`/api/v1/projects/${projectId}`)
      .set(auth(ownerToken)).send({ memberIds: [ownerId, legacyId, outsiderId] });
    expect(add.status).toBe(200);
    expect(add.body.data.memberIds).toContain(outsiderId);

    const assigned = await request(app).patch(`/api/v1/tasks/${existing.body.data.id}`)
      .set(auth(ownerToken)).send({ assigneeIds: [legacyId, outsiderId] });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.assignees.map((a: { id: string }) => a.id)).toContain(outsiderId);
  });
});

describe('free-workspace abuse guard (two owned Starter workspaces)', () => {
  it('first two workspaces allowed (onboarding + one more), third blocked 402 PLAN_LIMIT', async () => {
    const { token } = await registerAndVerify('Guard One', 'guard1@v2.dev');
    const first = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 1' });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 2' });
    expect(second.status).toBe(201);
    const third = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 3' });
    expect(third.status).toBe(402);
    expect(third.body.error.code).toBe('PLAN_LIMIT');
    expect(third.body.error.message).toMatch(/up to 2 workspaces/i);
    (globalThis as Record<string, unknown>).__guard = { token, wsId: first.body.data.id };
  });

  it('after upgrading an owned workspace to Pro, creation is unlimited (new ones start Starter)', async () => {
    const { token, wsId } = (globalThis as Record<string, unknown>).__guard as { token: string; wsId: string };
    const { Workspace } = await import('../src/models/Workspace.js');
    await Workspace.updateOne({ _id: wsId }, { plan: 'pro', planStatus: 'active', currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
    const third = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 3' });
    expect(third.status).toBe(201);
    const fourth = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 4' });
    expect(fourth.status).toBe(201);
    const billing = await request(app).get(`/api/v1/workspaces/${third.body.data.id}/billing`).set(auth(token));
    expect(billing.body.data.plan).toBe('starter');
  });

  it('cancelled-expired Pro no longer lifts the cap (lazy downgrade respected)', async () => {
    const { token, wsId } = (globalThis as Record<string, unknown>).__guard as { token: string; wsId: string };
    const { Workspace } = await import('../src/models/Workspace.js');
    await Workspace.updateOne({ _id: wsId }, { plan: 'pro', planStatus: 'cancel_at_period_end', currentPeriodEnd: new Date(Date.now() - 1000) });
    const blocked = await request(app).post('/api/v1/workspaces').set(auth(token)).send({ name: 'Guard WS 5' });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('PLAN_LIMIT');
  });

  it('being a member (not owner) of many workspaces is unaffected', async () => {
    const member = await registerAndVerify('Guard Member', 'guardmember@v2.dev');
    const { WorkspaceMember } = await import('../src/models/WorkspaceMember.js');
    const { Workspace } = await import('../src/models/Workspace.js');
    const others = await Workspace.find({ owner: { $ne: member.id } }).limit(3);
    for (const ws of others) {
      await WorkspaceMember.create({ workspace: ws._id, user: member.id, role: 'member' });
    }
    const own1 = await request(app).post('/api/v1/workspaces').set(auth(member.token)).send({ name: 'Member Own WS 1' });
    expect(own1.status).toBe(201);
    const own2 = await request(app).post('/api/v1/workspaces').set(auth(member.token)).send({ name: 'Member Own WS 2' });
    expect(own2.status).toBe(201);
  });

  it('grandfathered owner of 3+ Starter workspaces: existing work, new creation blocked', async () => {
    const legacy = await registerAndVerify('Guard Legacy', 'guardlegacy@v2.dev', 'Legacy WS A');
    const { createWorkspaceFor } = await import('../src/services/authService.js');
    await createWorkspaceFor(legacy.id, 'Legacy WS B'); // pre-rule data, bypasses the guard
    await createWorkspaceFor(legacy.id, 'Legacy WS C');
    const list = await request(app).get('/api/v1/workspaces').set(auth(legacy.token));
    expect(list.body.data).toHaveLength(3);
    const blocked = await request(app).post('/api/v1/workspaces').set(auth(legacy.token)).send({ name: 'Legacy WS D' });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('PLAN_LIMIT');
  });

  it('project limit counts existing projects: deleting one frees a slot on Starter', async () => {
    const { token } = await registerAndVerify('Slot Owner', 'slot@v2.dev', 'Slot WS');
    const ws = await request(app).get('/api/v1/workspaces').set(auth(token));
    const wsId = ws.body.data[0].id as string;
    const ids: string[] = [];
    for (const name of ['P1', 'P2', 'P3']) {
      const res = await request(app).post(`/api/v1/workspaces/${wsId}/projects`).set(auth(token)).send({ name });
      expect(res.status).toBe(201);
      ids.push(res.body.data.id);
    }
    const fourth = await request(app).post(`/api/v1/workspaces/${wsId}/projects`).set(auth(token)).send({ name: 'P4' });
    expect(fourth.status).toBe(402);
    expect(fourth.body.error.code).toBe('PLAN_LIMIT');
    const del = await request(app).delete(`/api/v1/projects/${ids[0]}`).set(auth(token));
    expect(del.status).toBe(200);
    const retry = await request(app).post(`/api/v1/workspaces/${wsId}/projects`).set(auth(token)).send({ name: 'P4' });
    expect(retry.status).toBe(201);
  });
});
