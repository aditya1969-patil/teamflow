// Dual-channel invites: registered invitees get an in-app notification
// (Accept/Decline) alongside the email link; both share one invite record.
// Env must be set BEFORE importing app/env modules.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars-long!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long!';
process.env.CLIENT_URL = 'http://localhost:3000';
for (const k of ['EMAILJS_SERVICE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_PRIVATE_KEY', 'EMAILJS_TEMPLATE_OTP', 'EMAILJS_TEMPLATE_INVITE', 'EMAILJS_TEMPLATE_GENERIC']) delete process.env[k];

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app: import('express').Express;
let mongo: MongoMemoryServer;
const mailLog: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function waitForMail(email: string, needle: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const line = mailLog.filter((l) => l.includes(`To: ${email}`) && l.includes(needle)).pop();
    if (line) return line;
    await sleep(50);
  }
  throw new Error(`No mail for ${email} containing ${needle}`);
}
async function registerAndVerify(name: string, email: string, workspaceName?: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'Password123', workspaceName });
  expect(reg.status).toBe(201);
  const line = await waitForMail(email, 'OTP:');
  const otp = /OTP: (\d{6})/.exec(line)![1]!;
  const res = await request(app).post('/api/v1/auth/verify-otp').send({ email, otp });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken as string, id: res.body.data.user.id as string };
}

let owner: { token: string; id: string };
let workspaceId = '';

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { mailLog.push(args.map(String).join(' ')); });
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  const { createApp } = await import('../src/app.js');
  const { initJobs } = await import('../src/jobs/index.js');
  await mongoose.connect(mongo.getUri());
  initJobs();
  app = createApp();
  owner = await registerAndVerify('Invite Owner', 'owner@invite.dev', 'Invite WS');
  const list = await request(app).get('/api/v1/workspaces').set(auth(owner.token));
  workspaceId = list.body.data[0].id;
}, 60000);

afterAll(async () => {
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongo?.stop();
});

async function invite(email: string) {
  const res = await request(app).post(`/api/v1/workspaces/${workspaceId}/invites`).set(auth(owner.token)).send({ email, role: 'member' });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}
async function inviteNotifications(token: string) {
  const res = await request(app).get('/api/v1/notifications').set(auth(token));
  expect(res.status).toBe(200);
  return (res.body.data.items as Array<{ type: string; body: string; read: boolean; metadata: Record<string, string> }>).filter((n) => n.type === 'invite');
}

describe('in-app invite notifications', () => {
  it('registered invitee gets notification; accept joins; email link then invalid', async () => {
    const invitee = await registerAndVerify('Invitee One', 'one@invite.dev', 'One WS');
    const inviteId = await invite('one@invite.dev');
    const mail = await waitForMail('one@invite.dev', '/invite/accept?token=');
    const token = /token=([^\s|]+)/.exec(mail)![1]!;

    const notes = await inviteNotifications(invitee.token);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.metadata.inviteId).toBe(inviteId);
    expect(notes[0]!.metadata.inviteStatus).toBe('pending');
    expect(notes[0]!.body).toContain('Invite Owner');
    expect(notes[0]!.body).toContain('Invite WS');

    const accept = await request(app).post(`/api/v1/invites/${inviteId}/accept`).set(auth(invitee.token));
    expect(accept.status).toBe(200);
    expect(accept.body.data.id).toBe(workspaceId);

    const after = await inviteNotifications(invitee.token);
    expect(after[0]!.metadata.inviteStatus).toBe('accepted');
    expect(after[0]!.read).toBe(true);

    const link = await request(app).post('/api/v1/invites/accept').set(auth(invitee.token)).send({ token });
    expect(link.status).toBe(400);
  });

  it('decline works and kills the email link', async () => {
    const invitee = await registerAndVerify('Invitee Two', 'two@invite.dev', 'Two WS');
    const inviteId = await invite('two@invite.dev');
    const mail = await waitForMail('two@invite.dev', '/invite/accept?token=');
    const token = /token=([^\s|]+)/.exec(mail)![1]!;

    const decline = await request(app).post(`/api/v1/invites/${inviteId}/decline`).set(auth(invitee.token));
    expect(decline.status).toBe(200);
    const notes = await inviteNotifications(invitee.token);
    expect(notes[0]!.metadata.inviteStatus).toBe('declined');

    const link = await request(app).post('/api/v1/invites/accept').set(auth(invitee.token)).send({ token });
    expect(link.status).toBe(400);
    const again = await request(app).post(`/api/v1/invites/${inviteId}/accept`).set(auth(invitee.token));
    expect(again.status).toBe(400);
  });

  it('revoke resolves the notification', async () => {
    const invitee = await registerAndVerify('Invitee Three', 'three@invite.dev', 'Three WS');
    const inviteId = await invite('three@invite.dev');
    expect(await inviteNotifications(invitee.token)).toHaveLength(1);

    const revoke = await request(app).delete(`/api/v1/workspaces/${workspaceId}/invites/${inviteId}`).set(auth(owner.token));
    expect(revoke.status).toBe(200);
    const notes = await inviteNotifications(invitee.token);
    expect(notes[0]!.metadata.inviteStatus).toBe('revoked');
    expect(notes[0]!.read).toBe(true);

    const accept = await request(app).post(`/api/v1/invites/${inviteId}/accept`).set(auth(invitee.token));
    expect(accept.status).toBe(400);
  });

  it('unregistered email gets no notification; wrong user cannot accept', async () => {
    const inviteId = await invite('ghost@invite.dev');
    const stranger = await registerAndVerify('Stranger', 'stranger@invite.dev', 'Stranger WS');
    expect(await inviteNotifications(stranger.token)).toHaveLength(0);

    const accept = await request(app).post(`/api/v1/invites/${inviteId}/accept`).set(auth(stranger.token));
    expect(accept.status).toBe(403);
    const decline = await request(app).post(`/api/v1/invites/${inviteId}/decline`).set(auth(stranger.token));
    expect(decline.status).toBe(403);
  });
});
