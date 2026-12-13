
import type { Role } from '@teamflow/shared';
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      workspaceId?: string;
      membership?: { id: string; role: Role; workspaceId: string; userId: string };
      requestId?: string;
    }
  }
}
export {};
