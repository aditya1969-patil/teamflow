// Mail driver (EmailJS server-side) unit tests. Env is read at import time,
// so each scenario stubs env, resets modules, and re-imports the driver.
import { describe, it, expect, vi, afterEach } from 'vitest';

const EMAILJS_ENV = {
  EMAILJS_SERVICE_ID: 'service_test',
  EMAILJS_PUBLIC_KEY: 'public_test',
  EMAILJS_PRIVATE_KEY: 'private_test',
  EMAILJS_TEMPLATE_OTP: 'template_otp',
  EMAILJS_TEMPLATE_INVITE: 'template_invite',
  EMAILJS_TEMPLATE_GENERIC: 'template_generic',
};

async function loadDriver(env: Record<string, string>) {
  vi.resetModules();
  for (const k of Object.keys(EMAILJS_ENV)) delete process.env[k];
  Object.assign(process.env, { NODE_ENV: 'test' }, env);
  return import('../src/drivers/mail.js');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('EmailJS mail driver', () => {
  it('OTP mail posts to EmailJS REST with otp template + params', async () => {
    const fetchMock = vi.fn(async () => new Response('OK', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { sendMail, otpEmail } = await loadDriver(EMAILJS_ENV);
    await sendMail({ to: 'user@example.com', ...otpEmail('123456') });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.emailjs.com/api/v1.0/email/send');
    const body = JSON.parse(init.body as string);
    expect(body.service_id).toBe('service_test');
    expect(body.template_id).toBe('template_otp');
    expect(body.user_id).toBe('public_test');
    expect(body.accessToken).toBe('private_test');
    expect(body.template_params.to_email).toBe('user@example.com');
    expect(body.template_params.otp).toBe('123456');
  });

  it('invite mail uses invite template with invite_link/workspace/inviter params', async () => {
    const fetchMock = vi.fn(async () => new Response('OK', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { sendMail, actionEmail } = await loadDriver(EMAILJS_ENV);
    await sendMail({
      to: 'invitee@example.com',
      ...actionEmail('invite', 'http://localhost:5173/invite/accept?token=x', 'extra', {
        workspace_name: 'Nova Studio', inviter_name: 'Owner', role: 'member',
      }),
    });
    const body = JSON.parse(((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]).body as string);
    expect(body.template_id).toBe('template_invite');
    expect(body.template_params.invite_link).toContain('/invite/accept?token=');
    expect(body.template_params.workspace_name).toBe('Nova Studio');
    expect(body.template_params.inviter_name).toBe('Owner');
  });

  it('reset mail uses generic template with reset_link param', async () => {
    const fetchMock = vi.fn(async () => new Response('OK', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { sendMail, actionEmail } = await loadDriver(EMAILJS_ENV);
    await sendMail({ to: 'user@example.com', ...actionEmail('reset', 'http://localhost:5173/reset?token=y') });
    const body = JSON.parse(((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]).body as string);
    expect(body.template_id).toBe('template_generic');
    expect(body.template_params.reset_link).toContain('/reset?token=');
  });

  it('falls back to console (no fetch) when EmailJS keys are absent', async () => {
    const fetchMock = vi.fn(async () => new Response('OK', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sendMail, otpEmail, emailJsConfigured } = await loadDriver({});
    expect(emailJsConfigured('otp')).toBe(false);
    await sendMail({ to: 'user@example.com', ...otpEmail('654321') });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join(' ')).toContain('OTP: 654321');
  });

  it('partial config (missing template) also falls back to console', async () => {
    const fetchMock = vi.fn(async () => new Response('OK', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sendMail, otpEmail } = await loadDriver({ ...EMAILJS_ENV, EMAILJS_TEMPLATE_OTP: '' });
    await sendMail({ to: 'user@example.com', ...otpEmail('111111') });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('EmailJS HTTP failure throws a clear error (queue retries it)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('The user_id is required', { status: 400 })));
    const { sendMail, otpEmail } = await loadDriver(EMAILJS_ENV);
    await expect(sendMail({ to: 'user@example.com', ...otpEmail('222222') }))
      .rejects.toThrow(/EmailJS failed \(400\)/);
  });
});
