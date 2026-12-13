import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { AssigneePicker } from './AssigneePicker';
import { useConfirm } from '@/components/ConfirmProvider';
import { createTaskSchema, type TaskInput, type TaskValues } from '@/lib/schemas';
import { TASK_STATUSES, PRIORITIES, type TaskDTO, type TaskStatus } from '@/lib/types';
import { useCreateTaskMutation, useUpdateTaskMutation, useGetMembersQuery, useGetProjectQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppSelector } from '@/store';
import { apiErrorMessage, canReassignTask, dueDateMin, isAdminRole, validateDueDate } from '@/lib/utils';
import { doneConfirmOptions } from '@/lib/confirm';

export function TaskModal({ open, onClose, projectId, workspaceId, initialStatus = 'todo', task }: { open: boolean; onClose: () => void; projectId: string; workspaceId: string; initialStatus?: TaskStatus; task?: TaskDTO | null }) {
  const confirm = useConfirm();
  const [createTask, { isLoading: creating }] = useCreateTaskMutation();
  const [updateTask, { isLoading: updating }] = useUpdateTaskMutation();
  const { data: members } = useGetMembersQuery(workspaceId, { skip: !workspaceId });
  const { data: project } = useGetProjectQuery(projectId, { skip: !projectId || !open });
  const { myRole } = useActiveWorkspace();
  const userId = useAppSelector((s) => s.auth.user?.id ?? null);
  const userName = useAppSelector((s) => s.auth.user?.name ?? null);
  const [dueDateError, setDueDateError] = useState<string | null>(null);
  const form = useForm<TaskInput, unknown, TaskValues>({ resolver: zodResolver(createTaskSchema), defaultValues: { title: '', description: '', status: initialStatus, priority: 'medium', dueDate: '', labels: '', assigneeIds: [] } });
  // New tasks cannot be due in the past; an existing past due date stays valid.
  const minDueDate = dueDateMin(task?.dueDate);
  useEffect(() => {
    if (open) {
      setDueDateError(null);
      if (task) form.reset({ title: task.title, description: task.description ?? '', status: task.status, priority: task.priority, dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '', labels: task.labels.join(', '), assigneeIds: task.assignees.map((a) => a.id) });
      else form.reset({ title: '', description: '', status: initialStatus === 'done' ? 'todo' : initialStatus, priority: 'medium', dueDate: '', labels: '', assigneeIds: [] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task, initialStatus]);
  const onSubmit = async (values: TaskValues) => {
    const dateError = validateDueDate(values.dueDate ?? '', minDueDate);
    if (dateError) {
      setDueDateError(dateError);
      toast.error(dateError);
      return;
    }
    // Completing via the modal asks first (subtask warning merged in).
    if (task && values.status === 'done' && task.status !== 'done') {
      const ok = await confirm(doneConfirmOptions({ title: values.title || task.title, subtasks: task.subtasks }, userName));
      if (!ok) return;
    }
    const labels = values.labels ? values.labels.split(',').map((l) => l.trim()).filter(Boolean) : [];
    const payload = { title: values.title, description: values.description, status: values.status, priority: values.priority, dueDate: values.dueDate || (task ? null : undefined), labels, assigneeIds: values.assigneeIds ?? [] };
    try {
      if (task) { await updateTask({ id: task.id, ...payload }).unwrap(); toast.success('Task updated'); }
      else { await createTask({ projectId, ...payload }).unwrap(); toast.success('Task created'); }
      onClose();
    } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  const selected = form.watch('assigneeIds') ?? [];
  const reassignAllowed = !task || canReassignTask(task, userId, myRole);
  // IMP-3: creating directly in Done is not allowed; editing may use every status.
  const statusOptions = task ? TASK_STATUSES : TASK_STATUSES.filter((s) => s.value !== 'done');
  const dueDateField = form.register('dueDate');
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{task ? 'Edit task' : 'Create task'}</DialogTitle><DialogDescription>{task ? 'Update task details.' : 'Add a new task to this project.'}</DialogDescription></DialogHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-2"><Label htmlFor="title">Title *</Label><Input id="title" placeholder="Task title" {...form.register('title')} />{form.formState.errors.title && <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>}</div>
          <div className="space-y-2"><Label htmlFor="description">Description</Label><Textarea id="description" placeholder="Describe the task..." {...form.register('description')} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label>Status</Label><Select {...form.register('status')}>{statusOptions.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></div>
            <div className="space-y-2"><Label>Priority</Label><Select {...form.register('priority')}>{PRIORITIES.map((p) => <option key={p} value={p} className="capitalize">{p}</option>)}</Select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="dueDate">Due date</Label>
              <Input
                id="dueDate"
                type="date"
                min={minDueDate}
                aria-invalid={!!dueDateError || undefined}
                {...dueDateField}
                onChange={(e) => { void dueDateField.onChange(e); setDueDateError(validateDueDate(e.target.value, minDueDate)); }}
                onBlur={(e) => { void dueDateField.onBlur(e); const err = validateDueDate(e.target.value, minDueDate); setDueDateError(err); if (err) toast.error(err); }}
              />
              {dueDateError && <p className="text-sm text-destructive" role="alert">{dueDateError}</p>}
            </div>
            <div className="space-y-2"><Label htmlFor="labels">Labels (comma separated)</Label><Input id="labels" placeholder="bug, frontend" {...form.register('labels')} /></div>
          </div>
          <div className="space-y-2"><Label>Assignees</Label>
            <AssigneePicker
              projectId={projectId}
              project={project}
              workspaceMembers={members}
              selectedIds={selected}
              onChange={(ids) => form.setValue('assigneeIds', ids)}
              canManageProjectMembers={isAdminRole(myRole)}
              disabled={!reassignAllowed}
            />
            {!reassignAllowed && <p className="text-xs text-muted-foreground">Only the task creator or an admin can change assignees.</p>}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={creating || updating}>{task ? 'Save changes' : 'Create task'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
