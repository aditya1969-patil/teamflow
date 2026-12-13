import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CalendarDays, MessageSquare, Paperclip, CheckSquare, GripVertical, Lock, CheckCircle2 } from 'lucide-react';
import { format, isPast, isToday } from 'date-fns';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import type { TaskDTO } from '@/lib/types';

const priorityStyles: Record<string, string> = {
  low: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  medium: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  high: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  urgent: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};
export function PriorityChip({ priority }: { priority: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize', priorityStyles[priority] ?? priorityStyles.medium)}>{priority}</span>;
}
export function TaskCard({ task, onClick, draggable = true }: { task: TaskDTO; onClick?: (t: TaskDTO) => void; draggable?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: !draggable });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const doneSub = task.subtasks.filter((s) => s.done).length;
  const overdue = task.dueDate && isPast(new Date(task.dueDate)) && task.status !== 'done';
  return (
    <div ref={setNodeRef} style={style} {...(draggable ? attributes : {})} {...(draggable ? listeners : {})}
      onClick={() => onClick?.(task)}
      className={cn('group rounded-lg border bg-card p-3 shadow-xs hover:shadow-md transition-shadow', draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-default', isDragging && 'opacity-50 shadow-lg ring-2 ring-primary')}
      role="button" tabIndex={0} aria-label={task.title}
      title={draggable ? undefined : 'Assigned tasks only'}
      onKeyDown={(e) => { if (e.key === 'Enter') onClick?.(task); }}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex min-w-0 items-start gap-1 text-sm font-medium leading-snug">
          {draggable
            ? <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            : <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Assigned tasks only" />}
          <span>{task.title}</span>
        </p>
        <PriorityChip priority={task.priority} />
      </div>
      {task.labels.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{task.labels.map((l) => <Badge key={l} variant="secondary" className="text-[10px] px-1.5 py-0">{l}</Badge>)}</div>}
      <div className="mt-3 flex items-center justify-between">
        <div className="flex -space-x-2">{task.assignees.slice(0, 3).map((a) => <UserAvatar key={a.id} name={a.name} avatarUrl={a.avatarUrl} className="h-6 w-6 ring-2 ring-card" />)}{task.assignees.length > 3 && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[10px] font-medium ring-2 ring-card">+{task.assignees.length - 3}</span>}</div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {task.subtasks.length > 0 && <span className="inline-flex items-center gap-0.5"><CheckSquare className="h-3.5 w-3.5" />{doneSub}/{task.subtasks.length}</span>}
          {task.commentCount > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3.5 w-3.5" />{task.commentCount}</span>}
          {task.attachmentCount > 0 && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3.5 w-3.5" />{task.attachmentCount}</span>}
        </div>
      </div>
      {task.status === 'done' && (
        <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {task.completedBy ? `Completed by ${task.completedBy.name}` : 'Completed'}{task.completedAt ? ` · ${format(new Date(task.completedAt), 'MMM d, yyyy')}` : ''}
        </p>
      )}
      {task.dueDate && task.status !== 'done' && <p className={cn('mt-2 inline-flex items-center gap-1 text-xs', overdue ? 'text-destructive font-semibold' : isToday(new Date(task.dueDate)) ? 'text-amber-600 font-medium' : 'text-muted-foreground')}><CalendarDays className="h-3.5 w-3.5" />{format(new Date(task.dueDate), 'MMM d, yyyy')}{overdue ? ' · Overdue' : ''}</p>}
    </div>
  );
}
