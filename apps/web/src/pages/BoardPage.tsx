import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { toast } from 'sonner';
import { ArrowLeft, Globe, Lock, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { KanbanColumn } from '@/components/board/KanbanColumn';
import { TaskCard } from '@/components/board/TaskCard';
import { TaskModal } from '@/components/board/TaskModal';
import { TaskDrawer } from '@/components/board/TaskDrawer';
import { TASK_STATUSES, PRIORITIES, type TaskDTO, type TaskStatus } from '@/lib/types';
import { useGetProjectQuery, useGetTasksQuery, useMoveTaskMutation, useGetMembersQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppSelector } from '@/store';
import { apiErrorMessage, assigneePickerOptions, canEditTask, isAdminRole } from '@/lib/utils';
import { useConfirm } from '@/components/ConfirmProvider';
import { doneConfirmOptions } from '@/lib/confirm';

export function BoardPage() {
  const { projectId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const taskParam = searchParams.get('task');
  const { data: project, isError: projectIsError, error: projectError, refetch: refetchProject } = useGetProjectQuery(projectId, { skip: !projectId });
  const workspaceId = project?.workspaceId ?? '';
  const { data: members } = useGetMembersQuery(workspaceId, { skip: !workspaceId });
  const { myRole } = useActiveWorkspace();
  const confirm = useConfirm();
  const userId = useAppSelector((s) => s.auth.user?.id ?? null);
  const userName = useAppSelector((s) => s.auth.user?.name ?? null);
  const hiddenTaskIds = useAppSelector((s) => s.ui.hiddenTaskIds);
  const [search, setSearch] = useState(''); const [assignee, setAssignee] = useState(''); const [priority, setPriority] = useState(''); const [label, setLabel] = useState('');
  const { data, isLoading } = useGetTasksQuery({ projectId, search: search || undefined, assignee: assignee || undefined, priority: priority || undefined, label: label || undefined }, { skip: !projectId });
  // Label options come from the unfiltered list so they do not shrink while filtering.
  const { data: unfilteredData } = useGetTasksQuery({ projectId }, { skip: !projectId });
  const [moveTask] = useMoveTaskMutation();
  const [activeTask, setActiveTask] = useState<TaskDTO | null>(null);
  const [modalOpen, setModalOpen] = useState(false); const [modalStatus, setModalStatus] = useState<TaskStatus>('todo'); const [editingTask, setEditingTask] = useState<TaskDTO | null>(null);
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);
  const handledTaskParam = useRef<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  // Hide tasks inside their delete+Undo window.
  const tasks = useMemo(() => (data?.items ?? []).filter((t) => !hiddenTaskIds.includes(t.id)), [data, hiddenTaskIds]);
  const unfilteredTasks = useMemo(() => (unfilteredData?.items ?? []).filter((t) => !hiddenTaskIds.includes(t.id)), [unfilteredData, hiddenTaskIds]);
  const allLabels = useMemo(() => Array.from(new Set(unfilteredTasks.flatMap((t) => t.labels))), [unfilteredTasks]);

  const assigneeOptions = useMemo(() => assigneePickerOptions(project, members), [project, members]);
  const archived = project?.status === 'archived';
  const isAdmin = isAdminRole(myRole);
  const canCreate = isAdmin && !archived;
  const canDrag = (t: TaskDTO) => !archived && canEditTask(t, userId, myRole);
  const anyDraggable = tasks.some(canDrag);

  const clearTaskParam = () => {
    if (!searchParams.has('task')) return;
    const next = new URLSearchParams(searchParams); next.delete('task'); setSearchParams(next, { replace: true });
  };
  const openTask = (t: TaskDTO) => {
    setDrawerTaskId(t.id);
    const next = new URLSearchParams(searchParams); next.set('task', t.id); setSearchParams(next, { replace: true });
  };
  const closeDrawer = () => { setDrawerTaskId(null); clearTaskParam(); };

  // BUG-2: open the drawer from ?task= deep links (handle each param value once,
  // so closing the drawer never reopens it on a refetch).
  useEffect(() => {
    if (!taskParam) { handledTaskParam.current = null; return; }
    if (!unfilteredData || handledTaskParam.current === taskParam) return;
    handledTaskParam.current = taskParam;
    if (unfilteredTasks.some((t) => t.id === taskParam)) setDrawerTaskId(taskParam);
    else {
      toast.error('Task not found');
      const next = new URLSearchParams(searchParams); next.delete('task'); setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskParam, unfilteredData]);

  const findStatusOf = (id: string): TaskStatus | undefined => {
    if (TASK_STATUSES.some((s) => s.value === id)) return id as TaskStatus;
    return tasks.find((t) => t.id === id)?.status;
  };
  const onDragStart = (e: DragStartEvent) => setActiveTask(tasks.find((t) => t.id === e.active.id) ?? null);
  const onDragEnd = async (e: DragEndEvent) => {
    setActiveTask(null);
    if (archived) return;
    const { active, over } = e;
    if (!over) return;
    const task = tasks.find((t) => t.id === active.id);
    const targetStatus = findStatusOf(String(over.id));
    if (!task || !targetStatus || !canDrag(task)) return;
    if (targetStatus === 'done' && task.status !== 'done') {
      const ok = await confirm(doneConfirmOptions(task, userName));
      if (!ok) return; // no optimistic move happened, so the card returns to its column
    }
    const columnTasks = tasks.filter((t) => t.status === targetStatus && t.id !== task.id).sort((a, b) => a.position - b.position);
    let position: number;
    if (String(over.id) === targetStatus) position = columnTasks.length ? columnTasks[columnTasks.length - 1].position + 1000 : 1000;
    else {
      const overIdx = columnTasks.findIndex((t) => t.id === over.id);
      if (overIdx === -1) position = columnTasks.length ? columnTasks[columnTasks.length - 1].position + 1000 : 1000;
      else if (overIdx === 0) position = columnTasks[0].position - 1000;
      else position = (columnTasks[overIdx - 1].position + columnTasks[overIdx].position) / 2;
    }
    if (task.status === targetStatus && Math.abs(task.position - position) < 0.001) return;
    try { await moveTask({ id: task.id, projectId, status: targetStatus, position }).unwrap(); }
    catch (err) { toast.error(apiErrorMessage(err, 'Could not move task')); }
  };
  const openCreate = (status: TaskStatus) => { setEditingTask(null); setModalStatus(status === 'done' ? 'todo' : status); setModalOpen(true); };

  if (projectIsError) {
    const status = (projectError as { status?: number } | undefined)?.status;
    if (status === 403 || status === 404) {
      return (
        <div className="mx-auto max-w-md rounded-lg border border-dashed p-10 text-center">
          <Lock className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 text-xl font-bold">You don't have access to this project</h1>
          <p className="mt-1 text-sm text-muted-foreground">Ask a workspace admin to add you to this project.</p>
          <Button className="mt-4" asChild><Link to="/app/projects">Back to projects</Link></Button>
        </div>
      );
    }
    return (
      <div className="rounded-lg border p-6 text-center">
        <p className="text-sm text-muted-foreground">Could not load this project.</p>
        <Button className="mt-3" onClick={() => refetchProject()}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/app/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Projects</Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold">{project?.name ?? 'Project board'}{project && (project.visibility === 'private'
            ? <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"><Lock className="h-3 w-3" />Private</span>
            : <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"><Globe className="h-3 w-3" />Public</span>)}</h1>
          {project?.description && <p className="text-sm text-muted-foreground">{project.description}</p>}
        </div>
        {canCreate && <Button onClick={() => openCreate('todo')}><Plus className="h-4 w-4" /> New task</Button>}
      </div>
      {archived && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">This project is archived — read-only</p>}
      {anyDraggable && <p className="text-xs text-muted-foreground">Drag cards to move them between columns</p>}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks..." className="pl-9" /></div>
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="w-52" aria-label="Filter by assignee">
          <option value="">All assignees</option>
          <optgroup label="Project members">
            {assigneeOptions.filter((m) => m.inProject).map((m) => <option key={m.id} value={m.id}>{m.name || m.email} ({m.email})</option>)}
          </optgroup>
          {assigneeOptions.some((m) => !m.inProject) && (
            <optgroup label="Workspace members (not in project)">
              {assigneeOptions.filter((m) => !m.inProject).map((m) => <option key={m.id} value={m.id}>{m.name || m.email} ({m.email})</option>)}
            </optgroup>
          )}
        </Select>
        <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-36" aria-label="Filter by priority"><option value="">All priorities</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
        <Select value={label} onChange={(e) => setLabel(e.target.value)} className="w-36" aria-label="Filter by label"><option value="">All labels</option>{allLabels.map((l) => <option key={l} value={l}>{l}</option>)}</Select>
      </div>
      {isLoading ? <div className="flex gap-3 overflow-x-auto">{TASK_STATUSES.map((s) => <Skeleton key={s.value} className="h-80 w-[280px] shrink-0" />)}</div>
        : (
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
            <div className="flex gap-3 overflow-x-auto pb-2 md:overflow-visible">
              {TASK_STATUSES.map((s) => <KanbanColumn key={s.value} status={s.value} label={s.label} tasks={tasks.filter((t) => t.status === s.value)} onAddTask={openCreate} onTaskClick={openTask} showAdd={canCreate} canDragTask={canDrag} />)}
            </div>
            <DragOverlay>{activeTask ? <TaskCard task={activeTask} /> : null}</DragOverlay>
          </DndContext>
        )}
      <TaskModal open={modalOpen} onClose={() => setModalOpen(false)} projectId={projectId} workspaceId={workspaceId} initialStatus={modalStatus} task={editingTask} />
      <TaskDrawer taskId={drawerTaskId} onClose={closeDrawer} onEdit={(t) => { setEditingTask(t); closeDrawer(); setModalOpen(true); }} />
    </div>
  );
}
