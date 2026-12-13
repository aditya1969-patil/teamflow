export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
/** Roles that occupy a paid seat. Viewers are free (view + comment only). */
export const BILLABLE_ROLES = ['owner', 'admin', 'member'] as const;
export const isBillableRole = (role: string) => (BILLABLE_ROLES as readonly string[]).includes(role);
export type Role = (typeof ROLES)[number];

export const TASK_STATUSES = ['todo', 'in-progress', 'review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PROJECT_STATUSES = ['active', 'completed', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/*
 * Project visibility (Model C): 'public' projects are visible to every
 * workspace member (view + comment; task creation stays Admin+), 'private'
 * projects only to project members + Owner/Admin. Default is 'public';
 * legacy projects without the field are treated as public.
 */
export const PROJECT_VISIBILITIES = ['public', 'private'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const INVITE_STATUSES = ['pending', 'accepted', 'expired', 'revoked', 'declined'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'task_assigned', 'task_updated', 'comment_mention', 'comment_added',
  'invite', 'due_reminder', 'project_updated', 'workspace',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Higher number = more privilege. Used for RBAC comparisons. */
export const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export const PLANS = ['starter', 'pro', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];
export const PLAN_STATUSES = ['active', 'cancel_at_period_end', 'past_due'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/*
 * Plan catalogue — single source of truth for limits + pricing.
 * Limits: null = unlimited. Pricing: marketing shows $8/user/month, but
 * Razorpay checkout charges INR (₹649/user/month) because USD may not be
 * enabled on Razorpay test accounts. Both figures live here so the landing
 * page and billing page never drift apart.
 */
export interface PlanConfig { projects: number | null; members: number | null; priceUsd: number | null; priceInrPaise: number; }
export const PLAN_CONFIG: Record<Plan, PlanConfig> = {
  starter: { projects: 3, members: 5, priceUsd: 0, priceInrPaise: 0 },
  pro: { projects: null, members: null, priceUsd: 8, priceInrPaise: 64900 },
  enterprise: { projects: null, members: null, priceUsd: null, priceInrPaise: 0 },
};
