import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isPast, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PriorityChip } from '@/components/board/TaskCard';
import { useGetProjectsQuery, useGetTasksQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { cn, taskDeepLink } from '@/lib/utils';
import { useAppSelector } from '@/store';
import type { TaskDTO } from '@/lib/types';

// Calendar aggregates tasks across projects by fetching each project's tasks via the first project list,
// plus dashboard-independent approach: we query tasks per project through child components is complex;
// simpler: fetch tasks for all projects using a combined hook pattern below.
function ProjectTasks({ projectId, onTasks }: { projectId: string; onTasks: (pid: string, tasks: TaskDTO[]) => void }) {
  const { data } = useGetTasksQuery({ projectId });
  const tasks = data?.items;
  useEffect(() => { if (tasks) onTasks(projectId, tasks); }, [tasks, projectId, onTasks]);
  return null;
}
export function CalendarPage() {
  const { activeId } = useActiveWorkspace();
  const hiddenTaskIds = useAppSelector((s) => s.ui.hiddenTaskIds);
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState<Date>(new Date());
  const [byProject, setByProject] = useState<Record<string, TaskDTO[]>>({});
  const { data: projectsData, isLoading } = useGetProjectsQuery({ workspaceId: activeId ?? '' }, { skip: !activeId });
  const onTasks = useMemo(() => (pid: string, tasks: TaskDTO[]) => setByProject((prev) => (prev[pid] === tasks ? prev : { ...prev, [pid]: tasks })), []);
  const projectIds = useMemo(() => new Set((projectsData?.items ?? []).map((p) => p.id)), [projectsData]);
  // Prune tasks whose project no longer exists (deleted/archived away).
  const allTasks = useMemo(() => Object.values(byProject).flat().filter((t) => t.dueDate && projectIds.has(t.projectId) && !hiddenTaskIds.includes(t.id)), [byProject, projectIds, hiddenTaskIds]);
  const monthStart = startOfMonth(cursor);
  const days = eachDayOfInterval({ start: startOfWeek(monthStart), end: endOfWeek(endOfMonth(cursor)) });
  const tasksOn = (day: Date) => allTasks.filter((t) => isSameDay(new Date(t.dueDate as string), day));
  const selectedTasks = tasksOn(selected);
  return (
    <div className="space-y-5">
      {projectsData?.items.map((p) => <ProjectTasks key={p.id} projectId={p.id} onTasks={onTasks} />)}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Calendar</h1><p className="text-sm text-muted-foreground">Tasks by due date across projects.</p></div>
        <div className="flex items-center gap-2"><Button variant="outline" size="icon" onClick={() => setCursor(subMonths(cursor, 1))} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Button><span className="min-w-36 text-center font-semibold">{format(cursor, 'MMMM yyyy')}</span><Button variant="outline" size="icon" onClick={() => setCursor(addMonths(cursor, 1))} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Button><Button variant="outline" size="sm" onClick={() => { setCursor(new Date()); setSelected(new Date()); }}>Today</Button></div>
      </div>
      {isLoading ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-lg border bg-card p-3">
            <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="py-1.5">{d}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">
              {days.map((day) => {
                const dayTasks = tasksOn(day);
                return (
                  <button key={day.toISOString()} onClick={() => setSelected(day)} className={cn('min-h-20 rounded-md border p-1.5 text-left align-top transition-colors hover:bg-accent', !isSameMonth(day, cursor) && 'opacity-40', isToday(day) && 'border-primary ring-1 ring-primary', isSameDay(day, selected) && 'bg-accent')}>
                    <span className={cn('text-xs font-semibold', isToday(day) && 'text-primary')}>{format(day, 'd')}</span>
                    <span className="mt-1 block space-y-0.5">{dayTasks.slice(0, 2).map((t) => { const overdue = isPast(new Date(t.dueDate as string)) && t.status !== 'done'; return <span key={t.id} className={cn('block truncate rounded px-1 py-0.5 text-[10px] font-medium', overdue ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300')}>{t.title}</span>; })}{dayTasks.length > 2 && <span className="block text-[10px] text-muted-foreground">+{dayTasks.length - 2} more</span>}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <h2 className="font-semibold">{format(selected, 'EEEE, MMM d')}</h2>
            <div className="mt-3 space-y-2">
              {selectedTasks.map((t) => { const overdue = isPast(new Date(t.dueDate as string)) && t.status !== 'done'; return <Link key={t.id} to={taskDeepLink(t.projectId, t.id)} className={cn('block rounded-md border px-3 py-2 hover:bg-accent', overdue && 'border-destructive/50')}><span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{t.title}</span><PriorityChip priority={t.priority} /></span>{overdue && <span className="text-xs font-semibold text-destructive">Overdue</span>}</Link>; })}
              {selectedTasks.length === 0 && <p className="text-sm text-muted-foreground">No tasks due this day.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
