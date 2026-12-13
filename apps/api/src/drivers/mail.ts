import { env, isProd } from '../config/env.js';
import { logger } from '../utils/logger.js';

export type MailKind = 'otp' | 'invite' | 'generic';

export interface MailMessage {
  to: string; subject: string; html: string; text: string; actionUrl?: string;
  /** Which EmailJS template to use. Defaults to the generic template. */
  kind?: MailKind;
  /** Extra EmailJS template variables (otp, invite_link, workspace_name, ...). */
  params?: Record<string, string>;
  /** Dev-console-only extra (e.g. the OTP code). Logged by the console driver
   *  outside production, exactly like action links; never sent or logged in prod. */
  consoleNote?: string;
}

// Mail driver: EmailJS (server-side REST) when the EMAILJS_* keys are set,
// otherwise console. EmailJS sends through the account owner's connected
// Gmail, so OTP/invite mail reaches any inbox with no verified domain —
// the trade-off is the free-plan quota (200 emails/month) and mail coming
// from a personal address. The OTP/invite tokens are still generated and
// verified only on this server; the browser never sees EmailJS keys.
// Console driver logs action links ONLY outside production (so devs can click
// verify/reset/invite links); in production without EmailJS it logs the event
// without the secret link.
const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';
const EMAILJS_TIMEOUT_MS = 10_000;

function templateIdFor(kind: MailKind): string {
  if (kind === 'otp') return env.EMAILJS_TEMPLATE_OTP;
  if (kind === 'invite') return env.EMAILJS_TEMPLATE_INVITE;
  return env.EMAILJS_TEMPLATE_GENERIC;
}

export function emailJsConfigured(kind: MailKind = 'generic'): boolean {
  return Boolean(
    env.EMAILJS_SERVICE_ID && env.EMAILJS_PUBLIC_KEY && env.EMAILJS_PRIVATE_KEY && templateIdFor(kind),
  );
}

export async function sendMail(msg: MailMessage): Promise<void> {
  const kind = msg.kind ?? 'generic';
  if (emailJsConfigured(kind)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMAILJS_TIMEOUT_MS);
    try {
      const res = await fetch(EMAILJS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          service_id: env.EMAILJS_SERVICE_ID,
          template_id: templateIdFor(kind),
          user_id: env.EMAILJS_PUBLIC_KEY,
          accessToken: env.EMAILJS_PRIVATE_KEY,
          template_params: {
            to_email: msg.to,
            subject: msg.subject,
            message: msg.text,
            ...(msg.actionUrl ? { action_link: msg.actionUrl } : {}),
            ...msg.params,
          },
        }),
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`EmailJS failed (${res.status}): ${detail}`);
      }
      return;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!isProd) {
    logger.info({ to: msg.to, subject: msg.subject, actionUrl: msg.actionUrl }, '[mail:console] email (dev)');
    // Also plain console so links are visible even with pino formatting
    console.log(`[mail] To: ${msg.to} | ${msg.subject}${msg.actionUrl ? ` | ${msg.actionUrl}` : ''}${msg.consoleNote ? ` | ${msg.consoleNote}` : ''}`);
  } else {
    logger.info({ to: msg.to, subject: msg.subject }, '[mail:console] email event (no provider configured)');
  }
}

export function actionEmail(
  kind: 'verify' | 'reset' | 'invite',
  actionUrl: string,
  extra?: string,
  params?: Record<string, string>,
): Omit<MailMessage, 'to'> {
  const titles = { verify: 'Verify your TeamFlow email', reset: 'Reset your TeamFlow password', invite: 'You are invited to a TeamFlow workspace' };
  const subject = titles[kind];
  const text = `${subject}\n\n${extra ?? ''}\nOpen this link: ${actionUrl}\nIf you did not request this, ignore this email.`;
  const html = `<p>${subject}</p>${extra ? `<p>${extra}</p>` : ''}<p><a href="${actionUrl}">Continue</a></p><p>If you did not request this, ignore this email.</p>`;
  const linkParam: Record<string, string> = kind === 'invite' ? { invite_link: actionUrl } : kind === 'reset' ? { reset_link: actionUrl } : {};
  return {
    subject, text, html, actionUrl,
    kind: kind === 'invite' ? 'invite' : 'generic',
    params: { ...linkParam, ...params },
  };
}

/** Registration OTP email. The code is in the body; consoleNote mirrors it to
 *  the dev console so local testing works without a mail provider. */
export function otpEmail(code: string): Omit<MailMessage, 'to'> {
  const subject = 'Your TeamFlow verification code';
  const text = `${subject}\n\nYour verification code is ${code}. It expires in 10 minutes.\nIf you did not create a TeamFlow account, ignore this email.`;
  const html = `<p>${subject}</p><p>Your verification code is <strong>${code}</strong>. It expires in 10 minutes.</p><p>If you did not create a TeamFlow account, ignore this email.</p>`;
  return { subject, text, html, kind: 'otp', params: { otp: code }, consoleNote: `OTP: ${code}` };
}
