import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { badRequest, unauthorized, conflict, apiError, tooManyRequests } from '../utils/errors.js';
import { sha256, randomToken, slugify } from '../utils/helpers.js';
import { signAccessToken, issueRefreshToken } from '../utils/tokens.js';
import { userDTO, workspaceDTO } from './mappers.js';
import { emitToUser, emitToWorkspace, getIO } from '../sockets/index.js';
import { SOCKET_EVENTS } from '@teamflow/shared';
import { enqueue } from '../drivers/queue.js';
import { actionEmail, otpEmail } from '../drivers/mail.js';
import { storeAvatarFile, deleteAvatarByUrl } from '../drivers/storage.js';
import { env } from '../config/env.js';
import type { RegisterInput, LoginInput, VerifyOtpInput } from '@teamflow/shared';

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  let slug = base; let i = 1;
  while (await Workspace.exists({ slug })) { i++; slug = `${base}-${i}`; }
  return slug;
}
export async function createWorkspaceFor(userId: string, name: string) {
  const ws = await Workspace.create({ name, slug: await uniqueSlug(name), owner: userId });
  await WorkspaceMember.create({ workspace: ws._id, user: userId, role: 'owner' });
  // Switcher/onboarding refresh for the creator's other tabs.
  emitToUser(userId, SOCKET_EVENTS.WORKSPACE_CREATED, { workspaceId: String(ws._id), workspace: workspaceDTO(ws as never, 'owner', 1) });
  return ws;
}

/** Profile changes refresh header (user room) + member lists/assignees in every workspace the user belongs to. */
async function emitUserUpdated(user: InstanceType<typeof User>) {
  const dto = userDTO(user as never);
  emitToUser(String(user._id), SOCKET_EVENTS.USER_UPDATED, { userId: String(user._id), user: dto });
  if (!getIO()) return;
  const memberships = await WorkspaceMember.find({ user: user._id }).select('workspace');
  for (const m of memberships) {
    emitToWorkspace(String(m.workspace), SOCKET_EVENTS.USER_UPDATED, { userId: String(user._id), user: dto });
  }
}

/*
 * Email OTP registration (v2).
 * - register creates a PENDING user (registrationPending=true,
 *   emailVerified=false) and emails a 6-digit code; NO tokens, NO workspace
 *   yet (the workspace name is parked on pendingWorkspaceName).
 * - verify-otp activates the account, creates the parked workspace and
 *   returns the normal login token payload.
 * - Legacy users (pre-OTP) have emailVerified=false but registrationPending
 *   unset — they are grandfathered and never blocked. Only
 *   registrationPending===true gates login / re-registration / cleanup.
 */
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

type PendingUser = InstanceType<typeof User> & {
  otpHash?: string | null; otpExpiresAt?: Date | null; otpAttempts?: number; otpLastSentAt?: Date | null;
};
const OTP_SELECT = '+otpHash +otpExpiresAt +otpAttempts +otpLastSentAt';
export function isPendingVerification(user: { emailVerified?: unknown; registrationPending?: unknown }): boolean {
  return user.emailVerified === false && user.registrationPending === true;
}
// Email is mixed into the hash so a leaked hash cannot be replayed across accounts.
const otpHashFor = (email: string, code: string) => sha256(`${email.toLowerCase()}:${code}`);

function assertOtpCooldown(user: PendingUser) {
  const last = user.otpLastSentAt ? new Date(user.otpLastSentAt).getTime() : 0;
  const waitMs = last + OTP_RESEND_COOLDOWN_MS - Date.now();
  if (waitMs > 0) {
    const retryAfterSec = Math.ceil(waitMs / 1000);
    throw tooManyRequests(`Please wait ${retryAfterSec}s before requesting a new code`, { retryAfterSec });
  }
}

async function issueOtp(user: PendingUser): Promise<void> {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  user.otpHash = otpHashFor(user.email, code);
  user.otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  user.otpAttempts = 0;
  user.otpLastSentAt = new Date();
  await user.save();
  await enqueue('sendEmail', { to: user.email, ...otpEmail(code) });
}

export async function register(input: RegisterInput) {
  const existing = await User.findOne({ email: input.email }).select(OTP_SELECT) as PendingUser | null;
  if (existing && !isPendingVerification(existing)) {
    throw conflict('An account with this email already exists');
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  if (existing) {
    // Unverified re-registration: refresh credentials from the new attempt
    // and send a fresh code (60s cooldown still applies).
    assertOtpCooldown(existing);
    existing.name = input.name;
    existing.passwordHash = passwordHash;
    if (input.workspaceName) existing.pendingWorkspaceName = input.workspaceName;
    await issueOtp(existing);
    return { status: 'otp_required' as const, email: existing.email };
  }
  const user = await User.create({
    name: input.name, email: input.email, passwordHash,
    emailVerified: false, registrationPending: true,
    pendingWorkspaceName: input.workspaceName ?? null,
  }) as PendingUser;
  await issueOtp(user);
  return { status: 'otp_required' as const, email: user.email };
}

export async function verifyOtp(input: VerifyOtpInput) {
  const user = await User.findOne({ email: input.email }).select(OTP_SELECT) as PendingUser | null;
  if (!user || !isPendingVerification(user)) throw badRequest('Invalid or expired verification code');
  if (!user.otpHash || !user.otpExpiresAt) {
    throw badRequest('No active verification code. Request a new code to continue.');
  }
  if (new Date(user.otpExpiresAt).getTime() < Date.now()) {
    throw badRequest('Verification code has expired. Request a new code to continue.');
  }
  const expected = Buffer.from(user.otpHash, 'utf8');
  const actual = Buffer.from(otpHashFor(user.email, input.otp), 'utf8');
  const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  if (!matches) {
    user.otpAttempts = (user.otpAttempts ?? 0) + 1;
    if (user.otpAttempts >= OTP_MAX_ATTEMPTS) {
      user.otpHash = null; user.otpExpiresAt = null;
      await user.save();
      throw badRequest('Too many incorrect attempts. Request a new code to continue.');
    }
    await user.save();
    throw badRequest('Invalid verification code', { attemptsRemaining: OTP_MAX_ATTEMPTS - user.otpAttempts });
  }
  const pendingWorkspaceName = user.pendingWorkspaceName;
  user.emailVerified = true;
  user.registrationPending = false;
  user.pendingWorkspaceName = null;
  user.otpHash = null; user.otpExpiresAt = null; user.otpAttempts = 0; user.otpLastSentAt = null;
  await user.save();
  if (pendingWorkspaceName) await createWorkspaceFor(String(user._id), pendingWorkspaceName);
  const refreshToken = await issueRefreshToken(user._id);
  return { accessToken: signAccessToken(String(user._id)), refreshToken, user: userDTO(user as never) };
}

export async function resendOtp(email: string) {
  const user = await User.findOne({ email }).select(OTP_SELECT) as PendingUser | null;
  // Generic response for unknown/verified emails — no enumeration. A code is
  // only actually sent to a pending (unverified) registration.
  if (user && isPendingVerification(user)) {
    assertOtpCooldown(user);
    await issueOtp(user);
  }
  return { status: 'otp_sent' as const };
}

export async function login(input: LoginInput) {
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user) throw unauthorized('Invalid email or password');
  const okPw = await bcrypt.compare(input.password, user.passwordHash);
  if (!okPw) throw unauthorized('Invalid email or password');
  if (isPendingVerification(user)) {
    throw apiError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email with the code we sent you, or request a new code.');
  }
  const refreshToken = await issueRefreshToken(user._id);
  return { accessToken: signAccessToken(String(user._id)), refreshToken, user: userDTO(user as never) };
}

/*
 * Refresh rotation with reuse detection:
 * - Valid, unused token -> atomically claim it, issue a new one, link
 *   replacedBy.
 * - The immediately-previous token presented again within a short grace
 *   window, once -> concurrent duplicate (StrictMode double-invoke,
 *   parallel 401 reauth in two tabs): issue a fresh token instead of
 *   treating the legitimate client as a thief.
 * - Revoked token replayed after the grace window, or a second time ->
 *   reuse: revoke ALL tokens for the user (family revocation) and reject.
 * - Unknown/expired -> reject.
 */
const REFRESH_GRACE_MS = 30_000;

async function issueRotatedToken(userId: InstanceType<typeof RefreshToken>['user']) {
  const newRaw = randomToken();
  const newRecord = await RefreshToken.create({
    user: userId, tokenHash: sha256(newRaw),
    expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000),
  });
  return { newRaw, newRecord };
}

export async function refresh(rawToken: string | undefined) {
  if (!rawToken) throw unauthorized('Missing refresh token');
  const tokenHash = sha256(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash }).select('user');
  if (!existing) throw unauthorized('Invalid refresh token');
  // Create the replacement first so the atomic claim can link replacedBy
  // in the same update — a concurrent duplicate must never observe a
  // revoked token with no replacement (that window broke the grace path).
  const { newRaw, newRecord } = await issueRotatedToken(existing.user);
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null },
    { revokedAt: new Date(), replacedBy: newRecord._id },
    { new: true },
  );
  if (claimed) {
    if (claimed.expiresAt < new Date()) {
      await RefreshToken.deleteOne({ _id: newRecord._id });
      throw unauthorized('Refresh token expired');
    }
    const user = await User.findById(claimed.user);
    if (!user) {
      await RefreshToken.deleteOne({ _id: newRecord._id });
      throw unauthorized('User not found');
    }
    return { accessToken: signAccessToken(String(user._id)), refreshToken: newRaw, user: userDTO(user as never) };
  }
  await RefreshToken.deleteOne({ _id: newRecord._id });
  const record = await RefreshToken.findOne({ tokenHash });
  if (!record) throw unauthorized('Invalid refresh token');
  // Concurrent-duplicate grace: token was rotated moments ago, its
  // replacement is still active, and grace has not been redeemed yet.
  const withinGrace = record.revokedAt && Date.now() - new Date(record.revokedAt).getTime() <= REFRESH_GRACE_MS;
  if (withinGrace && record.replacedBy && !record.graceRedeemedAt) {
    const replacement = await RefreshToken.findById(record.replacedBy);
    if (replacement && !replacement.revokedAt) {
      const redeemed = await RefreshToken.findOneAndUpdate(
        { _id: record._id, graceRedeemedAt: null },
        { graceRedeemedAt: new Date() },
        { new: true },
      );
      if (redeemed) {
        const user = await User.findById(record.user);
        if (!user) throw unauthorized('User not found');
        const { newRaw } = await issueRotatedToken(record.user);
        return { accessToken: signAccessToken(String(user._id)), refreshToken: newRaw, user: userDTO(user as never) };
      }
    }
  }
  await RefreshToken.updateMany({ user: record.user, revokedAt: null }, { revokedAt: new Date() });
  throw unauthorized('Refresh token reuse detected; all sessions revoked');
}

export async function logout(rawToken: string | undefined) {
  if (rawToken) await RefreshToken.updateOne({ tokenHash: sha256(rawToken), revokedAt: null }, { revokedAt: new Date() });
}

export async function forgotPassword(email: string) {
  const user = await User.findOne({ email }).select('+resetTokenHash +resetTokenExpires');
  // Always succeed silently to avoid email enumeration.
  if (!user) return;
  const raw = randomToken();
  user.resetTokenHash = sha256(raw);
  user.resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();
  const url = `${env.CLIENT_URL.split(',')[0]}/reset-password?token=${raw}`;
  await enqueue('sendEmail', { to: user.email, ...actionEmail('reset', url) });
}

export async function resetPassword(token: string, password: string) {
  const user = await User.findOne({ resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() } }).select('+passwordHash +resetTokenHash +resetTokenExpires');
  if (!user) throw badRequest('Invalid or expired reset token');
  user.passwordHash = await bcrypt.hash(password, 12);
  user.resetTokenHash = null; user.resetTokenExpires = null;
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
}

export async function verifyEmail(token: string) {
  const user = await User.findOne({ verifyTokenHash: sha256(token), verifyTokenExpires: { $gt: new Date() } }).select('+verifyTokenHash +verifyTokenExpires');
  if (!user) throw badRequest('Invalid or expired verification token');
  const pendingWorkspaceName = user.pendingWorkspaceName;
  user.emailVerified = true; user.verifyTokenHash = null; user.verifyTokenExpires = null;
  user.registrationPending = false; user.pendingWorkspaceName = null;
  await user.save();
  if (pendingWorkspaceName) await createWorkspaceFor(String(user._id), pendingWorkspaceName);
  return userDTO(user as never);
}

export async function me(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw unauthorized('User not found');
  return userDTO(user as never);
}

export async function updateMe(userId: string, input: { name?: string; avatarUrl?: string | null }) {
  const user = await User.findById(userId);
  if (!user) throw unauthorized('User not found');
  if (input.name !== undefined) user.name = input.name;
  if (input.avatarUrl !== undefined) user.avatarUrl = input.avatarUrl;
  await user.save();
  await emitUserUpdated(user);
  return userDTO(user as never);
}

/** Avatar upload (BUG-9): stored publicly (rendered in <img> tags). */
export async function setAvatar(userId: string, file: Express.Multer.File) {
  const user = await User.findById(userId);
  if (!user) throw unauthorized('User not found');
  const previous = user.avatarUrl;
  const stored = await storeAvatarFile(file.buffer, file.originalname);
  user.avatarUrl = stored.url;
  await user.save();
  await deleteAvatarByUrl(previous);
  await emitUserUpdated(user);
  return userDTO(user as never);
}

export async function removeAvatar(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw unauthorized('User not found');
  const previous = user.avatarUrl;
  user.avatarUrl = null;
  await user.save();
  await deleteAvatarByUrl(previous);
  await emitUserUpdated(user);
  return userDTO(user as never);
}
