import type { TaskDTO } from './types';
import { incompleteSubtaskCount } from './utils';

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

/**
 * Single confirmation shown before a task is marked Done (drag, drawer
 * status select, or edit modal). The incomplete-subtask warning is merged
 * into this dialog so the user never sees two confirms in a row.
 */
export function doneConfirmOptions(task: Pick<TaskDTO, 'title' | 'subtasks'>, userName?: string | null): ConfirmOptions {
  const incomplete = incompleteSubtaskCount(task);
  const who = userName?.trim() ? userName : 'you';
  const base = `"${task.title}" will move to Done and be recorded as completed by ${who}.`;
  const warning = incomplete > 0
    ? ` ${incomplete} subtask${incomplete === 1 ? ' is' : 's are'} still incomplete — complete anyway?`
    : '';
  return {
    title: 'Mark completed by you?',
    description: base + warning,
    confirmLabel: 'Mark completed',
    cancelLabel: 'Cancel',
  };
}
