import { z } from 'zod';
// Local form schemas mirroring @teamflow/shared (registerSchema etc.) — coordinator reconciles imports.
export const loginSchema = z.object({ email: z.email({ error: 'Enter a valid email' }), password: z.string().min(1, 'Password is required') });
export const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.email({ error: 'Enter a valid email' }),
  password: z.string().min(8, 'Password must be at least 8 characters').regex(/[A-Z]/, 'Include an uppercase letter').regex(/[0-9]/, 'Include a number'),
  workspaceName: z.string().optional(),
});
export const createProjectSchema = z.object({ name: z.string().min(2, 'Project name is required'), description: z.string().optional(), color: z.string().optional(), visibility: z.enum(['public', 'private']).optional(), memberIds: z.array(z.string()).optional() });
export const createTaskSchema = z.object({
  title: z.string().min(2, 'Title is required'), description: z.string().optional(),
  status: z.enum(['todo', 'in-progress', 'review', 'done']).default('todo'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueDate: z.string().optional(), labels: z.string().optional(),
  assigneeIds: z.array(z.string()).optional(),
});
export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
export type ProjectValues = z.infer<typeof createProjectSchema>;
export type TaskValues = z.infer<typeof createTaskSchema>;
// Form field values before schema defaults are applied (status/priority optional on input).
export type TaskInput = z.input<typeof createTaskSchema>;
