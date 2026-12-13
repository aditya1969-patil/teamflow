import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ConfirmFn, ConfirmOptions } from '@/lib/confirm';

const ConfirmContext = createContext<ConfirmFn | null>(null);

interface PendingConfirm {
  id: number;
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

/**
 * Promise-based confirmation dialogs (replaces native browser confirms everywhere).
 * Mounted once at the app root; callers `await confirm({...})`.
 * Requests queue, so overlapping confirms resolve one at a time.
 * Radix provides the focus trap and Esc-to-cancel behaviour.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<PendingConfirm[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback<ConfirmFn>((options) => new Promise<boolean>((resolve) => {
    const id = nextId.current++;
    setQueue((q) => [...q, { id, options, resolve }]);
  }), []);

  const current = queue[0] ?? null;

  const settle = useCallback((id: number, value: boolean) => {
    setQueue((q) => {
      // Ignore stale settles (e.g. Radix firing onOpenChange after the
      // Action/Cancel button already settled this dialog).
      if (q[0]?.id !== id) return q;
      q[0].resolve(value);
      return q.slice(1);
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {current && (
        <AlertDialog
          open
          onOpenChange={(open) => { if (!open) settle(current.id, false); }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{current.options.title}</AlertDialogTitle>
              {current.options.description && (
                <AlertDialogDescription>{current.options.description}</AlertDialogDescription>
              )}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => settle(current.id, false)}>
                {current.options.cancelLabel ?? 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                className={cn(buttonVariants({ variant: current.options.destructive ? 'destructive' : 'default' }))}
                onClick={() => settle(current.id, true)}
              >
                {current.options.confirmLabel ?? 'Confirm'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}
