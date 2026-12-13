import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TaskCard } from './TaskCard';
import { cn } from '@/lib/utils';
import type { TaskDTO, TaskStatus } from '@/lib/types';

const dotColors: Record<TaskStatus, string> = { todo: 'bg-slate-400', 'in-progress': 'bg-indigo-500', review: 'bg-amber-500', done: 'bg-emerald-500' };
export function KanbanColumn({ status, label, tasks, onAddTask, onTaskClick, showAdd = true, canDragTask }: { status: TaskStatus; label: string; tasks: TaskDTO[]; onAddTask: (s: TaskStatus) => void; onTaskClick: (t: TaskDTO) => void; showAdd?: boolean; canDragTask?: (t: TaskDTO) => boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const sorted = [...tasks].sort((a, b) => a.position - b.position);
  // IMP-3: Done is reached by completing work, never by creating a task there.
  const canAdd = showAdd && status !== 'done';
  return (
    <div className="flex w-[280px] shrink-0 flex-col rounded-lg bg-muted/50 md:w-auto md:flex-1" data-testid={`column-${status}`}>
      <div className="flex items-center justify-between px-3 py-2.5">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><span className={cn('h-2.5 w-2.5 rounded-full', dotColors[status])} />{label}<span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground">{tasks.length}</span></h3>
        {canAdd && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onAddTask(status)} aria-label={`Add task to ${label}`}><Plus className="h-4 w-4" /></Button>}
      </div>
      <div ref={setNodeRef} className={cn('flex flex-1 flex-col gap-2 px-2 pb-2 min-h-[120px] rounded-b-lg transition-colors', isOver && 'bg-primary/10 ring-2 ring-inset ring-primary/40')}>
        <SortableContext items={sorted.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {sorted.map((t) => <TaskCard key={t.id} task={t} onClick={onTaskClick} draggable={canDragTask ? canDragTask(t) : true} />)}
        </SortableContext>
        {sorted.length === 0 && <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">No tasks here yet</p>}
        {canAdd && <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={() => onAddTask(status)}><Plus className="h-4 w-4" /> Add task</Button>}
      </div>
    </div>
  );
}
