// Local view types mirroring the API contract (kept in sync with @teamflow/shared DTOs).
export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export interface UserDTO { id: string; name: string; email: string; avatarUrl?: string | null; createdAt?: string }
export interface WorkspaceDTO { id: string; name: string; slug?: string; ownerId?: string; createdAt?: string; myRole?: Role; memberCount?: number }
export interface MemberDTO { id: string; workspaceId?: string; role: Role; user: UserDTO; userId?: string; name?: string; email?: string; avatarUrl?: string | null; joinedAt?: string }
export interface InviteDTO { id: string; email: string; role: Role; status?: string; expiresAt?: string; createdAt?: string }
export interface ProjectMemberDTO { id: string; name: string; email: string; avatarUrl?: string | null; joinedAt?: string }
export type ProjectVisibility = 'public' | 'private';
export interface ProjectDTO { id: string; workspaceId: string; name: string; description?: string; color?: string; status?: 'active' | 'completed' | 'archived'; visibility?: ProjectVisibility; archived?: boolean; dueDate?: string | null; memberIds?: string[]; members?: ProjectMemberDTO[]; createdBy?: string; taskCount?: number; completedCount?: number; progress?: number; taskCounts?: { total: number; done: number }; createdAt?: string; updatedAt?: string }
export interface SubtaskDTO { id: string; title: string; done: boolean }
export interface CompletionHistoryEntry { action: 'completed' | 'reopened'; by: { id: string; name: string } | null; at: string }
export interface TaskDTO { id: string; projectId: string; workspaceId: string; title: string; description?: string; status: TaskStatus; priority: Priority; assignees: UserDTO[]; assigneeIds?: string[]; labels: string[]; dueDate?: string | null; position: number; subtasks: SubtaskDTO[]; commentCount: number; attachmentCount: number; createdBy?: string | UserDTO; completedAt?: string | null; completedBy?: { id: string; name: string } | null; completionHistory?: CompletionHistoryEntry[]; createdAt: string; updatedAt: string }
export interface CommentDTO { id: string; taskId: string; body: string; author: UserDTO; mentions?: string[]; createdAt: string }
export interface AttachmentDTO { id: string; taskId: string; fileName?: string; name?: string; url: string; size?: number; mimeType?: string; uploadedBy?: UserDTO; uploadedById?: string; createdAt: string }
export interface NotificationDTO { id: string; type?: string; title?: string; message: string; body?: string; link?: string | null; metadata?: Record<string, unknown>; read: boolean; taskId?: string; projectId?: string; workspaceId?: string; createdAt: string }
export interface ActivityDTO { id: string; type?: string; action?: string; message?: string; actor?: UserDTO; user?: UserDTO; taskId?: string | null; projectId?: string | null; visibility?: 'project' | 'audit'; metadata?: Record<string, unknown>; createdAt: string }
export interface Paginated<T> { items: T[]; page: number; limit: number; total: number; totalPages: number }
export interface DashboardDTO { stats: { totalTasks: number; completedTasks: number; overdueTasks: number; activeProjects: number }; myTasks: { today: TaskDTO[]; upcoming: TaskDTO[]; overdue: TaskDTO[] }; projectSummaries: Array<ProjectDTO & { progress: number }>; recentActivity: ActivityDTO[] }
export interface AnalyticsDTO { byStatus: Array<{ status: TaskStatus; count: number }>; completedPerWeek: Array<{ week: string; count: number }>; workload: Array<{ userId: string; name: string; open: number; completed: number }>; overdue: number }
export interface SearchDTO { tasks: TaskDTO[]; projects: ProjectDTO[]; members: MemberDTO[] }
export const TASK_STATUSES: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'To Do' }, { value: 'in-progress', label: 'In Progress' },
  { value: 'review', label: 'Review' }, { value: 'done', label: 'Done' },
];
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];

/* ---------- auth / OTP (v2 contract) ---------- */
export interface AuthTokenPayload { accessToken: string; user: UserDTO }
export interface RegisterOtpResponse { status: 'otp_required'; email: string }
export interface ResendOtpResponse { status: 'otp_sent' }

/* ---------- billing (v2 contract) ---------- */
export type PlanId = 'starter' | 'pro' | 'enterprise';
export interface BillingPaymentDTO { id: string; amount: number; currency: string; status: string; plan: string; createdAt: string; razorpayPaymentId?: string | null }
export interface BillingDTO {
  plan: PlanId;
  planStatus: string;
  currentPeriodEnd: string | null;
  usage: { projects: number; members: number; viewers?: number };
  seats?: number | null; seatsUsed?: number;
  limits: { projects: number | null; members: number | null };
  payments: BillingPaymentDTO[];
  razorpayConfigured: boolean;
  keyId?: string;
  priceInrPaise: number;
}
export interface BillingCheckoutDTO { orderId: string; amount: number; currency: string; keyId: string }
