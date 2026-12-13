import type { Role, TaskStatus, Priority, ProjectStatus, ProjectVisibility, InviteStatus, NotificationType, Plan, PlanStatus } from './enums.js';

export interface UserDTO { id: string; name: string; email: string; avatarUrl?: string | null; emailVerified: boolean; createdAt: string; }
export interface WorkspaceDTO { id: string; name: string; slug: string; ownerId: string; myRole?: Role; memberCount?: number; plan?: Plan; planStatus?: PlanStatus; currentPeriodEnd?: string | null; createdAt: string; updatedAt: string; }
export interface MemberDTO { id: string; userId: string; name: string; email: string; avatarUrl?: string | null; role: Role; joinedAt: string; }
export interface InviteDTO { id: string; workspaceId: string; email: string; role: Role; status: InviteStatus; expiresAt: string; createdAt: string; }
export interface ProjectMemberDTO { id: string; name: string; email: string; avatarUrl?: string | null; joinedAt: string; }
export interface ProjectDTO {
  id: string; workspaceId: string; name: string; description: string; color: string;
  status: ProjectStatus; visibility: ProjectVisibility; dueDate: string | null; memberIds: string[];
  members: ProjectMemberDTO[]; createdBy: string;
  taskCounts?: { total: number; done: number }; createdAt: string; updatedAt: string;
}
export interface SubtaskDTO { id: string; title: string; done: boolean; }
export interface AssigneeDTO { id: string; name: string; email: string; avatarUrl?: string | null; }
export interface TaskDTO {
  id: string; workspaceId: string; projectId: string; title: string; description: string;
  status: TaskStatus; priority: Priority; position: number; labels: string[];
  dueDate: string | null; subtasks: SubtaskDTO[]; assignees: AssigneeDTO[]; assigneeIds: string[];
  createdBy: string; commentCount: number; attachmentCount: number;
  completedAt: string | null; completedBy: { id: string; name: string } | null;
  completionHistory: CompletionHistoryEntryDTO[];
  createdAt: string; updatedAt: string;
}
export interface CommentDTO { id: string; taskId: string; workspaceId: string; author: AssigneeDTO; body: string; mentions: string[]; createdAt: string; updatedAt: string; }
export interface AttachmentDTO { id: string; taskId: string; workspaceId: string; fileName: string; url: string; mimeType: string; size: number; uploadedBy: AssigneeDTO; uploadedById: string; createdAt: string; }
export interface NotificationDTO { id: string; userId: string; workspaceId?: string | null; type: NotificationType; title: string; body: string; link?: string | null; read: boolean; metadata?: Record<string, unknown>; createdAt: string; }
export interface ActivityDTO { id: string; workspaceId: string; projectId?: string | null; taskId?: string | null; actor: AssigneeDTO; action: string; message: string; visibility: 'project' | 'audit'; metadata?: Record<string, unknown>; createdAt: string; }

export interface Paginated<T> { items: T[]; page: number; limit: number; total: number; totalPages: number; }
export interface ApiSuccess<T> { success: true; data: T; }
export interface ApiErrorBody { success: false; error: { code: string; message: string; details?: unknown }; }
export interface AuthResponse { accessToken: string; user: UserDTO; }

export interface CompletionHistoryEntryDTO { action: 'completed' | 'reopened'; by: { id: string; name: string }; at: string; }

/** POST /auth/register (v2): no tokens until the email OTP is verified. */
export interface RegisterOtpResponse { status: 'otp_required'; email: string; }
/** POST /auth/resend-otp: always this shape (no email enumeration). */
export interface ResendOtpResponse { status: 'otp_sent'; }

export interface PaymentDTO {
  id: string; workspaceId: string; razorpayOrderId: string; razorpayPaymentId: string | null;
  amount: number; currency: string; status: 'created' | 'paid' | 'failed' | 'refunded';
  plan: Plan; createdAt: string;
}
export interface BillingDTO {
  workspaceId: string; plan: Plan; planStatus: PlanStatus; currentPeriodEnd: string | null;
  usage: { projects: number; members: number; viewers: number };
  /** Paid seats (billable roles). null on Starter/Enterprise. Viewers are free. */
  seats: number | null; seatsUsed: number;
  limits: { projects: number | null; members: number | null };
  payments: PaymentDTO[];
  razorpayConfigured: boolean; keyId: string | null;
  /** Pro price charged per member per month, in paise (₹649). */
  priceInrPaise: number; priceUsd: number | null;
  memberCountForPricing: number;
}
export interface CheckoutResponse { orderId: string; amount: number; currency: string; keyId: string; }
