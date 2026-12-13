import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleUndoableDelete, undoPendingDelete, isDeletePending } from '@/lib/pendingDelete';

describe('scheduleUndoableDelete', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('hides immediately, deletes after the delay, and does not restore on success', async () => {
    const onHide = vi.fn(); const onRestore = vi.fn();
    const execute = vi.fn(() => Promise.resolve());
    scheduleUndoableDelete({ key: 'task:t1', message: 'Task deleted', delayMs: 5000, onHide, onRestore, execute });
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
    expect(isDeletePending('task:t1')).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
    expect(isDeletePending('task:t1')).toBe(false);
  });

  it('undo cancels the delete and restores the item', async () => {
    const onHide = vi.fn(); const onRestore = vi.fn();
    const execute = vi.fn(() => Promise.resolve());
    scheduleUndoableDelete({ key: 'comment:c1', message: 'Comment deleted', delayMs: 5000, onHide, onRestore, execute });
    expect(undoPendingDelete('comment:c1')).toBe(true);
    expect(onRestore).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(execute).not.toHaveBeenCalled();
    expect(undoPendingDelete('comment:c1')).toBe(false);
  });

  it('restores the item when the delayed delete fails', async () => {
    const onRestore = vi.fn();
    const execute = vi.fn(() => Promise.reject({ status: 500, data: { error: { message: 'Server error' } } }));
    scheduleUndoableDelete({ key: 'task:t2', message: 'Task deleted', delayMs: 1000, onHide: vi.fn(), onRestore, execute });
    await vi.advanceTimersByTimeAsync(1000);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(onRestore).toHaveBeenCalledTimes(1);
  });
});
