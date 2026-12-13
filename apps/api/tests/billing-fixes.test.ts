// Billing fixes: period-expiry downgrade (cancelled or not) + Starter
// viewer counting (free tier counts everyone; Pro viewers free/unlimited).
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars-long!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long!';
process.env.CLIENT_URL = 'http://localhost:3000';
for (const k of ['EMAILJS_SERVICE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_PRIVATE_KEY', 'EMAILJS_TEMPLATE_OTP', 'EMAILJS_TEMPLATE_INVITE', 'EMAILJS_TEMPLATE_GENERIC', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) delete process.env[k];

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app: import('express').Express;
let mongo: MongoMemoryServer;
const mailLog: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const KEY_SECRET = 'test_key_secret';

async function registerAndVerify(name: string, email: string, workspaceName?: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'Password123', workspaceName });
  expect(reg.status).toBe(201);
  let otp = '';
  for (let i = 0; i < 40 && !otp; i++) {
    const line = mailLog.filter((l) => l.includes(`To: ${email}`) && l.includes('OTP:')).pop();
    if (line) otp = /OTP: (\d{6})/.exec(line)![1]!;
    else await sleep(50);
  }
  const res = await request(app).post('/api/v1/auth/verify-otp').send({ email, otp });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken as string, id: res.body.data.user.id as string };
}

let owner: { token: string; id: string };
let workspaceId = '';
let orderSeq = 0;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { mailLog.push(args.map(String).join(' ')); });
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  const { createApp } = await import('../src/app.js');
  const { initJobs } = await import('../src/jobs/index.js');
  await mongoose.connect(mongo.getUri());
  initJobs();
  app = createApp();
  owner = await registerAndVerify('Fix Owner', 'owner@fixes.dev', 'Fix WS');
  const list = await request(app).get('/api/v1/workspaces').set(auth(owner.token));
  workspaceId = list.body.data[0].id;
  const { RazorpayGateway, setPaymentGatewayForTests } = await import('../src/drivers/payment.js');
  const gateway = new RazorpayGateway('rzp_test_key', KEY_SECRET, 'whsec');
  gateway.createOrder = async (amount: number, currency: string) => ({ id: `order_fix_${++orderSeq}`, amount, currency });
  setPaymentGatewayForTests(gateway);
}, 60000);

afterAll(async () => {
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongo?.stop();
});

async function payOrder(orderId: string) {
  const paymentId = `pay_${orderId}`;
  const signature = crypto.createHmac('sha256', KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const res = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/verify`)
    .set(auth(owner.token))
    .send({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature });
  expect(res.status).toBe(200);
  return res.body.data;
}

describe('billing fixes', () => {
  it('Starter cap counts viewers: 5 total people blocks 6th viewer invite and accept', async () => {
    // Invite the target viewer while there is still room (invite alone does not count).
    const target = await registerAndVerify('Target Viewer', 'target@fixes.dev');
    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'target@fixes.dev', role: 'viewer' });
    expect(inv.status).toBe(201);

    // Fill the workspace to 5 total people (owner + 3 members + 1 viewer).
    const { WorkspaceMember } = await import('../src/models/WorkspaceMember.js');
    for (const role of ['member', 'member', 'member', 'viewer'] as const) {
      await WorkspaceMember.create({ workspace: workspaceId, user: new mongoose.Types.ObjectId(), role });
    }

    // 6th person blocked at invite time, whatever the role.
    const blockedInvite = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'sixth@fixes.dev', role: 'viewer' });
    expect(blockedInvite.status).toBe(402);
    expect(blockedInvite.body.error.message).toMatch(/5 people in total/i);

    // And the earlier pending viewer invite is blocked at accept time.
    const notes = await request(app).get('/api/v1/notifications').set(auth(target.token));
    const inviteNote = notes.body.data.items.find((n: { type: string }) => n.type === 'invite');
    const accept = await request(app).post(`/api/v1/invites/${inviteNote.metadata.inviteId}/accept`).set(auth(target.token));
    expect(accept.status).toBe(402);

    // Clean the filler rows back out for the Pro tests.
    await WorkspaceMember.deleteMany({ workspace: workspaceId, user: { $ne: owner.id } });
  });

  it('Pro viewers stay free beyond paid seats; unexpired Pro stays Pro', async () => {
    const checkout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(owner.token)).send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    const billing = await payOrder(checkout.body.data.orderId);
    expect(billing.plan).toBe('pro');
    expect(billing.seats).toBe(1);

    const viewerInvite = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'pro-viewer@fixes.dev', role: 'viewer' });
    expect(viewerInvite.status).toBe(201); // free/unlimited on Pro

    const read = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(owner.token));
    expect(read.body.data.plan).toBe('pro'); // period not expired
  });

  it('expired active Pro (never cancelled) lazy-downgrades; renewal starts fresh period', async () => {
    const { Workspace } = await import('../src/models/Workspace.js');
    await Workspace.updateOne({ _id: workspaceId }, {
      planStatus: 'active', currentPeriodEnd: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });

    const read = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(owner.token));
    expect(read.body.data.plan).toBe('starter');
    expect(read.body.data.currentPeriodEnd).toBeNull();

    // Workspace list agrees (no stale Pro shown anywhere).
    const list = await request(app).get('/api/v1/workspaces').set(auth(owner.token));
    expect(list.body.data.find((w: { id: string }) => w.id === workspaceId).plan).toBe('starter');

    // Starter limits apply to new creations again (3 projects max).
    for (let i = 0; i < 3; i++) {
      const p = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`)
        .set(auth(owner.token)).send({ name: `Fix Project ${i}` });
      expect(p.status).toBe(201);
    }
    const fourth = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(owner.token)).send({ name: 'Fix Project 4' });
    expect(fourth.status).toBe(402);

    // Renewal after expiry: fresh ~30-day period from payment, not from old end.
    const checkout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(owner.token)).send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    const billing = await payOrder(checkout.body.data.orderId);
    expect(billing.plan).toBe('pro');
    const end = new Date(billing.currentPeriodEnd).getTime();
    expect(end).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    expect(end).toBeLessThan(Date.now() + 31 * 24 * 60 * 60 * 1000);
  });
});
