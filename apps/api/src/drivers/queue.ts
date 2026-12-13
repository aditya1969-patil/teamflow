import { logger } from '../utils/logger.js';

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;
const handlers = new Map<string, JobHandler>();

/*
 * In-process job runner with a single enqueue(name, payload) API.
 * Jobs run asynchronously in the same process with one retry; errors are
 * logged, never thrown into the request path. Recurring work (due
 * reminders, OTP cleanup, invite expiry) is scheduled with timers in
 * jobs/index.ts. This keeps the deployment to a single API process with
 * no extra infrastructure to run or pay for.
 */
export function registerHandler(name: string, handler: JobHandler) { handlers.set(name, handler); }

export async function enqueue(name: string, payload: Record<string, unknown>): Promise<void> {
  const handler = handlers.get(name);
  if (!handler) { logger.warn({ name }, 'No job handler registered'); return; }
  setImmediate(async () => {
    try { await handler(payload); }
    catch (err) {
      logger.warn({ name, err }, 'Job failed, retrying once');
      try { await handler(payload); } catch (e2) { logger.error({ name, err: e2 }, 'Job failed after retry'); }
    }
  });
}
