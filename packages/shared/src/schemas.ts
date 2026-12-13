import { z } from 'zod';
import { ROLES, TASK_STATUSES, PRIORITIES, PROJECT_STATUSES, PROJECT_VISIBILITIES } from './enums.js';

export const roleSchema = z.enum(ROLES);
// Accepts the legacy alias 'in-review' and normalizes it to canonical 'review'.
// (Zod 4: z.preprocess is deprecated; transform + pipe is the replacement.)
export const taskStatusSchema = z.unknown().transform((v) => (v === 'in-review' ? 'review' : v)).pipe(z.enum(TASK_STATUSES));
// Trim + lowercase first, then validate the email format (Zod 4 top-level format).
const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
export const prioritySchema = z.enum(PRIORITIES);
export const projectStatusSchema = z.enum(PROJECT_STATUSES);
export const projectVisibilitySchema = z.enum(PROJECT_VISIBILITIES);

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: z.string().min(8).max(128),
  workspaceName: z.string().trim().min(2).max(80).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updateMeSchema = z.object({ name: z.string().trim().min(2).max(80).optional(), avatarUrl: z.url().nullable().optional() });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: z.string().min(10), password: z.string().min(8).max(128) });
export const verifyEmailSchema = z.object({ token: z.string().min(10) });

// Email OTP registration (v2): register returns otp_required (no tokens);
// verify-otp exchanges the 6-digit code for the normal token payload.
export const verifyOtpSchema = z.object({
  email: emailSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
});
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export const resendOtpSchema = z.object({ email: emailSchema });
export type ResendOtpInput = z.infer<typeof resendOtpSchema>;

// Billing (Razorpay checkout). Only 'pro' is purchasable self-serve.
export const checkoutSchema = z.object({ plan: z.literal('pro') });
export const addSeatsSchema = z.object({ count: z.number().int().min(1).max(100) });
export type AddSeatsInput = z.infer<typeof addSeatsSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export const acceptInviteSchema = z.object({ token: z.string().min(10) });

export const createWorkspaceSchema = z.object({ name: z.string().trim().min(2).max(80) });
export const updateWorkspaceSchema = z.object({ name: z.string().trim().min(2).max(80).optional() });
export const updateMemberRoleSchema = z.object({ role: roleSchema });
export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['admin', 'member', 'viewer']).default('member'),
});
export type InviteInput = z.infer<typeof inviteSchema>;

// Date input with a clear error for unparseable strings (z.coerce.date()
// would produce a generic 'Invalid input' for e.g. dueDate: 'next friday').
export const dateInputSchema = z.unknown().transform((v, ctx): Date | null => {
  if (v === null) return null;
  const d = v instanceof Date ? v : (typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) {
    ctx.addIssue({ code: 'custom', message: 'Invalid date — send an ISO date string (e.g. 2026-12-31)' });
    return null;
  }
  return d;
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(2000).optional().default(''),
  color: z.string().max(32).optional().default('#6366f1'),
  // Model C: public by default; Admin+ may create a private project.
  visibility: projectVisibilitySchema.optional().default('public'),
  dueDate: dateInputSchema.optional(),
  memberIds: z.array(z.string()).optional().default([]),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().max(2000).optional(),
  color: z.string().max(32).optional(),
  status: projectStatusSchema.optional(),
  visibility: projectVisibilitySchema.optional(),
  dueDate: dateInputSchema.optional(),
  memberIds: z.array(z.string()).optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const subtaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  done: z.boolean().optional().default(false),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(5000).optional().default(''),
  status: taskStatusSchema.optional().default('todo'),
  priority: prioritySchema.optional().default('medium'),
  assigneeIds: z.array(z.string()).optional().default([]),
  labels: z.array(z.string().trim().max(40)).max(10).optional().default([]),
  dueDate: dateInputSchema.optional(),
  subtasks: z.array(subtaskSchema).max(50).optional().default([]),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(5000).optional(),
  status: taskStatusSchema.optional(),
  priority: prioritySchema.optional(),
  assigneeIds: z.array(z.string()).optional(),
  labels: z.array(z.string().trim().max(40)).max(10).optional(),
  dueDate: dateInputSchema.optional(),
  subtasks: z.array(subtaskSchema).max(50).optional(),
  position: z.number().optional(),
});
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const moveTaskSchema = z.object({
  status: taskStatusSchema,
  position: z.number().finite(),
});
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

export const updateSubtaskSchema = z.object({ done: z.boolean() });
export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  // Identity-bound mentions: user ids explicitly selected in the UI dropdown.
  // The server validates each id is a project member; free-text @names never notify.
  mentionUserIds: z.array(z.string()).max(20).optional().default([]),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});
