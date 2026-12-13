// Seat-based billing + free Viewer role.
// Env must be set BEFORE importing app/env modules.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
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
  owner = await registerAndVerify('Seat Owner', 'owner@seats.dev', 'Seat WS');
  const list = await request(app).get('/api/v1/workspaces').set(auth(owner.token));
  workspaceId = list.body.data[0].id;
  const { RazorpayGateway, setPaymentGatewayForTests } = await import('../src/drivers/payment.js');
  const gateway = new RazorpayGateway('rzp_test_key', KEY_SECRET, 'whsec');
  gateway.createOrder = async (amount: number, currency: string) => ({ id: `order_seat_${++orderSeq}`, amount, currency });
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

describe('seats + viewer', () => {
  it('solo Pro purchase = 1 seat; billable invite blocked, viewer invite free', async () => {
    const checkout = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/checkout`)
      .set(auth(owner.token)).send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    expect(checkout.body.data.amount).toBe(64900); // 1 seat
    const billing = await payOrder(checkout.body.data.orderId);
    expect(billing.plan).toBe('pro');
    expect(billing.seats).toBe(1);
    expect(billing.seatsUsed).toBe(1);

    const blocked = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'member@seats.dev', role: 'member' });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('PLAN_LIMIT');
    expect(blocked.body.error.message).toMatch(/seat/i);

    const viewerInvite = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'future-viewer@seats.dev', role: 'viewer' });
    expect(viewerInvite.status).toBe(201); // free even with all seats used
  });

  it('viewer can view + comment but cannot create/edit tasks or be assignee', async () => {
    const viewer = await registerAndVerify('Viewer One', 'viewer@seats.dev');
    const inv = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'viewer@seats.dev', role: 'viewer' });
    expect(inv.status).toBe(201);
    const notes = await request(app).get('/api/v1/notifications').set(auth(viewer.token));
    const inviteNote = notes.body.data.items.find((n: { type: string }) => n.type === 'invite');
    expect(inviteNote).toBeTruthy();
    const accept = await request(app).post(`/api/v1/invites/${inviteNote.metadata.inviteId}/accept`).set(auth(viewer.token));
    expect(accept.status).toBe(200);

    const project = await request(app).post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(owner.token)).send({ name: 'Seat Project', memberIds: [viewer.id] });
    expect(project.status).toBe(201);
    const projectId = project.body.data.id;

    const task = await request(app).post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(owner.token)).send({ title: 'Owner task' });
    expect(task.status).toBe(201);
    const taskId = task.body.data.id;

    // Viewer sees the public project + task, can comment.
    const board = await request(app).get(`/api/v1/projects/${projectId}/tasks`).set(auth(viewer.token));
    expect(board.status).toBe(200);
    const comment = await request(app).post(`/api/v1/tasks/${taskId}/comments`)
      .set(auth(viewer.token)).send({ body: 'Looks good' });
    expect(comment.status).toBe(201);

    // But cannot create, edit, or be assigned.
    const create = await request(app).post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(viewer.token)).send({ title: 'Viewer task' });
    expect(create.status).toBe(403);
    const edit = await request(app).patch(`/api/v1/tasks/${taskId}`)
      .set(auth(viewer.token)).send({ title: 'Hacked' });
    expect(edit.status).toBe(403);
    const assign = await request(app).patch(`/api/v1/tasks/${taskId}`)
      .set(auth(owner.token)).send({ assigneeIds: [viewer.id] });
    expect(assign.status).toBe(400);
    expect(assign.body.error.message).toMatch(/Viewer/i);

    const billing = await request(app).get(`/api/v1/workspaces/${workspaceId}/billing`).set(auth(owner.token));
    expect(billing.body.data.usage.viewers).toBe(1);
    expect(billing.body.data.seatsUsed).toBe(1); // viewer free
  });

  it('add-seats is prorated and then billable invite works; viewer->member needs seat', async () => {
    // Half the period left => ~half price for 1 seat.
    const { Workspace } = await import('../src/models/Workspace.js');
    await Workspace.updateOne({ _id: workspaceId }, { currentPeriodEnd: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000) });
    const seatsOrder = await request(app).post(`/api/v1/workspaces/${workspaceId}/billing/seats`)
      .set(auth(owner.token)).send({ count: 1 });
    expect(seatsOrder.status).toBe(201);
    expect(seatsOrder.body.data.amount).toBeGreaterThanOrEqual(32000);
    expect(seatsOrder.body.data.amount).toBeLessThanOrEqual(33000);
    const billing = await payOrder(seatsOrder.body.data.orderId);
    expect(billing.seats).toBe(2);
    // Period unchanged by seat purchase (still ~15 days, not extended to 45).
    expect(new Date(billing.currentPeriodEnd).getTime()).toBeLessThan(Date.now() + 16 * 24 * 60 * 60 * 1000);

    const invite = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth(owner.token)).send({ email: 'member@seats.dev', role: 'member' });
    expect(invite.status).toBe(201);
  });
});
