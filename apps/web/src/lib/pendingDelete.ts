import { toast } from 'sonner';
import { apiErrorMessage } from './utils';

/**
 * Delete + Undo without an API change: the item is hidden optimistically
 * (onHide) and the real DELETE is sent after a short delay, unless the user
 * taps Undo in the toast (onRestore). Timers live at module level, so the
 * pending delete survives drawer close and in-app navigation. A full page
 * reload inside the undo window cancels the delete and the item reappears —
 * the safe failure mode. If the DELETE fails, the item is restored and an
 * error toast explains why.
 */
export const UNDO_DELETE_DELAY_MS = 5000;

interface PendingEntry {
  timer: ReturnType<typeof setTimeout>;
  onRestore: () => void;
}

const pending = new Map<string, PendingEntry>();

export function scheduleUndoableDelete(options: {
  /** Unique key, e.g. `task:<id>` or `comment:<id>`. */
  key: string;
  message: string;
  delayMs?: number;
  onHide: () => void;
  onRestore: () => void;
  execute: () => Promise<void>;
}): void {
  const { key, message, onHide, onRestore, execute } = options;
  const delayMs = options.delayMs ?? UNDO_DELETE_DELAY_MS;
  if (pending.has(key)) return;
  onHide();
  const timer = setTimeout(() => {
    pending.delete(key);
    execute().catch((err: unknown) => {
      onRestore();
      toast.error(apiErrorMessage(err, 'Could not delete. The item has been restored.'));
    });
  }, delayMs);
  pending.set(key, { timer, onRestore });
  toast.success(message, {
    duration: delayMs,
    action: {
      label: 'Undo',
      onClick: () => { undoPendingDelete(key); },
    },
  });
}

/** Cancel a pending delete and restore the item. Returns false when nothing was pending. */
export function undoPendingDelete(key: string): boolean {
  const entry = pending.get(key);
  if (!entry) return false;
  clearTimeout(entry.timer);
  pending.delete(key);
  entry.onRestore();
  toast.success('Delete undone');
  return true;
}

export function isDeletePending(key: string): boolean {
  return pending.has(key);
}
