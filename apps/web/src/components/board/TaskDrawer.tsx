import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { X, Plus, Trash2, Paperclip, Send, FileText, Pencil, Loader2, Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { PriorityChip } from './TaskCard';
import { AssigneePicker } from './AssigneePicker';
import { TASK_STATUSES, PRIORITIES, type CommentDTO, type ProjectMemberDTO, type TaskDTO } from '@/lib/types';
import { useGetTaskQuery, useUpdateTaskMutation, useDeleteTaskMutation, useToggleSubtaskMutation, useGetCommentsQuery, useAddCommentMutation, useDeleteCommentMutation, useGetAttachmentsQuery, useUploadAttachmentMutation, useDeleteAttachmentMutation, useGetProjectActivityQuery, useGetProjectQuery, useGetMembersQuery, openAttachment } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppDispatch, useAppSelector } from '@/store';
import { hideComment, hideTask, unhideComment, unhideTask } from '@/store/uiSlice';
import { useConfirm } from '@/components/ConfirmProvider';
import { doneConfirmOptions } from '@/lib/confirm';
import { scheduleUndoableDelete, undoPendingDelete } from '@/lib/pendingDelete';
import { activityTarget, apiErrorMessage, canDeleteTask, canEditTask, canReassignTask, dueDateMin, isAdminRole, projectMemberOptions, validateDueDate } from '@/lib/utils';

function escapeRegExp(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function renderMentions(body: string, mentionedNames: string[]) {
  const names = [...mentionedNames].sort((a, b) => b.length - a.length).filter(Boolean);
  const pattern = names.length > 0 ? new RegExp(`(@(?:${names.map(escapeRegExp).join('|')}))`, 'g') : /(@\w+)/g;
  return body.split(pattern).map((part, i) => part.startsWith('@') ? <span key={i} className="font-semibold text-primary">{part}</span> : <span key={i}>{part}</span>);
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function TaskDrawer({ taskId, onClose, onEdit }: { taskId: string | null; onClose: () => void; onEdit: (t: TaskDTO) => void }) {
  const { data, isFetching } = useGetTaskQuery(taskId ?? '', { skip: !taskId });
  // IMP-8: keep rendering the last known task while a refetch is in flight.
  const lastTaskRef = useRef<TaskDTO | null>(null);
  if (data) lastTaskRef.current = data;
  const task = data ?? (lastTaskRef.current?.id === taskId ? lastTaskRef.current : null);

  const [updateTask] = useUpdateTaskMutation(); const [deleteTask] = useDeleteTaskMutation(); const [toggleSubtask] = useToggleSubtaskMutation();
  const { data: comments } = useGetCommentsQuery(taskId ?? '', { skip: !taskId });
  const [addComment, { isLoading: commenting }] = useAddCommentMutation();
  const [deleteComment] = useDeleteCommentMutation();
  const { data: attachments } = useGetAttachmentsQuery(taskId ?? '', { skip: !taskId });
  const [upload] = useUploadAttachmentMutation(); const [deleteAttachment] = useDeleteAttachmentMutation();
  const { data: activity } = useGetProjectActivityQuery(task ? { projectId: task.projectId, page: 1, limit: 20 } : '', { skip: !task });
  const { data: project } = useGetProjectQuery(task?.projectId ?? '', { skip: !task });
  const { data: workspaceMembers } = useGetMembersQuery(task?.workspaceId ?? '', { skip: !task });
  const { myRole } = useActiveWorkspace();
  const dispatch = useAppDispatch();
  const confirm = useConfirm();
  const userId = useAppSelector((s) => s.auth.user?.id ?? null);
  const userName = useAppSelector((s) => s.auth.user?.name ?? null);
  const accessToken = useAppSelector((s) => s.auth.accessToken);
  const hiddenTaskIds = useAppSelector((s) => s.ui.hiddenTaskIds);
  const hiddenCommentIds = useAppSelector((s) => s.ui.hiddenCommentIds);

  const [commentBody, setCommentBody] = useState(''); const [newSubtask, setNewSubtask] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const savedTimer = useRef<number | undefined>(undefined);
  const [pendingUpload, setPendingUpload] = useState<{ name: string; progress: number } | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  // IMP-7 mention state: identity-bound selections, never substring matching.
  const [dueDateLocal, setDueDateLocal] = useState('');
  const [dueDateError, setDueDateError] = useState<string | null>(null);
  const lastDueToastRef = useRef<string | null>(null);
  const [recordedMentions, setRecordedMentions] = useState<Array<{ name: string; userId: string }>>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const projectMembers = useMemo(() => projectMemberOptions(project, workspaceMembers), [project, workspaceMembers]);
  const mentionOptions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return projectMembers.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)).slice(0, 8);
  }, [projectMembers, mentionQuery]);

  const serverDueDate = task?.dueDate ? task.dueDate.slice(0, 10) : '';
  useEffect(() => { setDueDateLocal(serverDueDate); setDueDateError(null); lastDueToastRef.current = null; }, [task?.id, serverDueDate]);

  if (!taskId) return null;
  if (hiddenTaskIds.includes(taskId)) {
    return (
      <div className="fixed inset-0 z-50">
        <div className="absolute inset-0 bg-black/40" onClick={onClose} />
        <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l bg-background shadow-xl p-6" role="dialog" aria-label="Task deleted">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Task deleted</h2>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></Button>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">This task was just deleted. You can undo within a few seconds of deleting it.</p>
          <div className="mt-4 flex gap-2">
            <Button variant="outline" onClick={() => { if (undoPendingDelete(`task:${taskId}`)) onClose(); }}>Undo delete</Button>
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </div>
        </aside>
      </div>
    );
  }
  if (!task) return <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md border-l bg-background shadow-xl p-6"><p className="text-sm text-muted-foreground">Loading task...</p></div>;

  const archived = project?.status === 'archived';
  const editable = !archived && canEditTask(task, userId, myRole);
  const deletable = !archived && canDeleteTask(task, userId, myRole);
  const isAdmin = isAdminRole(myRole);

  const markSaved = () => { setSaveState('saved'); window.clearTimeout(savedTimer.current); savedTimer.current = window.setTimeout(() => setSaveState('idle'), 2000); };
  const markError = () => { setSaveState('error'); window.clearTimeout(savedTimer.current); savedTimer.current = window.setTimeout(() => setSaveState('idle'), 3000); };
  const patch = async (body: Record<string, unknown>) => {
    setSaveState('saving');
    try { await updateTask({ id: task.id, ...body }).unwrap(); markSaved(); }
    catch (e) { markError(); toast.error(apiErrorMessage(e)); }
  };
  const handleStatusChange = async (status: string) => {
    if (status === 'done' && task.status !== 'done') {
      const ok = await confirm(doneConfirmOptions(task, userName));
      if (!ok) return; // select is controlled by task.status, so it stays put
    }
    void patch({ status });
  };
  const minDueDate = dueDateMin(task.dueDate);
  const handleDueDateChange = (value: string) => {
    setDueDateLocal(value);
    if (!value) { setDueDateError(null); return; }
    const err = validateDueDate(value, minDueDate);
    if (err) {
      setDueDateError(err);
      const toastKey = `${value}:${err}`;
      if (lastDueToastRef.current !== toastKey) { lastDueToastRef.current = toastKey; toast.error(err); }
      return;
    }
    setDueDateError(null);
    lastDueToastRef.current = null;
    void patch({ dueDate: value });
  };
  const handleDueDateBlur = () => {
    if (!dueDateLocal && task.dueDate) { void patch({ dueDate: null }); return; }
    if (dueDateError) setDueDateLocal(serverDueDate); // revert the invalid typed value; error text stays visible
  };
  const handleToggleSubtask = async (subtaskId: string, done: boolean) => {
    setSaveState('saving');
    try { await toggleSubtask({ taskId: task.id, subtaskId, done }).unwrap(); markSaved(); }
    catch (e) { markError(); toast.error(apiErrorMessage(e)); }
  };
  const handleAddSubtask = async () => {
    if (!newSubtask.trim()) return;
    await patch({ subtasks: [...task.subtasks.map((s) => ({ title: s.title, done: s.done })), { title: newSubtask.trim(), done: false }] });
    setNewSubtask('');
  };

  const detectMention = (value: string, cursor: number) => {
    const before = value.slice(0, cursor);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (m) { setMentionQuery(m[1]); setMentionIndex(0); } else setMentionQuery(null);
  };
  const onCommentChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setCommentBody(e.target.value);
    detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
  };
  const selectMention = (member: ProjectMemberDTO) => {
    const ta = textareaRef.current;
    const cursor = ta?.selectionStart ?? commentBody.length;
    const before = commentBody.slice(0, cursor);
    const after = commentBody.slice(cursor);
    const replaced = before.replace(/(?:^|\s)@([^\s@]*)$/, (match) => `${match.startsWith('@') ? '' : match[0]}@${member.name} `);
    const next = replaced + after;
    setCommentBody(next);
    setRecordedMentions((prev) => [...prev.filter((x) => x.userId !== member.id), { name: member.name, userId: member.id }]);
    setMentionQuery(null);
    window.setTimeout(() => { ta?.focus(); const pos = replaced.length; ta?.setSelectionRange(pos, pos); }, 0);
  };
  const onCommentKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery === null || mentionOptions.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex((i) => (i + 1) % mentionOptions.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); selectMention(mentionOptions[mentionIndex]); }
    else if (e.key === 'Escape') setMentionQuery(null);
  };
  const handleComment = async () => {
    if (!commentBody.trim()) return;
    const mentionUserIds = Array.from(new Set(recordedMentions.filter((m) => commentBody.includes(`@${m.name}`)).map((m) => m.userId)));
    try { await addComment({ taskId: task.id, body: commentBody.trim(), mentionUserIds }).unwrap(); setCommentBody(''); setRecordedMentions([]); setMentionQuery(null); }
    catch (e) { toast.error(apiErrorMessage(e)); }
  };
  const handleDeleteComment = (c: CommentDTO) => {
    scheduleUndoableDelete({
      key: `comment:${c.id}`,
      message: 'Comment deleted',
      onHide: () => dispatch(hideComment(c.id)),
      onRestore: () => dispatch(unhideComment(c.id)),
      execute: async () => { await deleteComment({ taskId: task.id, commentId: c.id }).unwrap(); },
    });
  };
  const mentionedNamesFor = (c: CommentDTO): string[] => {
    if (c.mentions && c.mentions.length > 0) return projectMembers.filter((m) => c.mentions?.includes(m.id)).map((m) => m.name);
    return projectMembers.map((m) => m.name);
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setPendingUpload({ name: f.name, progress: 0 });
    try {
      await upload({ taskId: task.id, file: f, onProgress: (pct) => setPendingUpload({ name: f.name, progress: pct }) }).unwrap();
      toast.success('File attached');
    } catch (err) { toast.error(apiErrorMessage(err)); }
    setPendingUpload(null);
  };
  const handleDeleteAttachment = async (id: string) => {
    setDeletingAttachmentId(id);
    try { await deleteAttachment({ id, taskId: task.id }).unwrap(); toast.success('Attachment deleted'); }
    catch (e) { toast.error(apiErrorMessage(e)); }
    setDeletingAttachmentId(null);
  };
  const handleOpenAttachment = async (id: string) => {
    try { await openAttachment(id, accessToken); } catch (e) { toast.error(apiErrorMessage(e, 'Could not open this attachment')); }
  };
  const handleDelete = () => {
    scheduleUndoableDelete({
      key: `task:${task.id}`,
      message: 'Task deleted',
      onHide: () => dispatch(hideTask(task.id)),
      onRestore: () => dispatch(unhideTask(task.id)),
      execute: async () => { await deleteTask(task.id).unwrap(); },
    });
    onClose();
  };

  const recentActivity = (activity?.items ?? []).slice(0, 8);

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l bg-background shadow-xl" role="dialog" aria-label="Task details">
        {isFetching && <div className="h-0.5 w-full overflow-hidden bg-primary/20"><div className="h-full w-1/3 animate-pulse bg-primary" /></div>}
        <div className="flex items-center justify-between border-b px-5 py-3">
          <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">Task details
            {saveState === 'saving' && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…</span>}
            {saveState === 'saved' && <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><Check className="h-3.5 w-3.5" /> Saved</span>}
            {saveState === 'error' && <span className="text-xs text-destructive">Could not save</span>}
          </span>
          <div className="flex gap-1">
            {editable && <Button variant="ghost" size="sm" onClick={() => onEdit(task)}><Pencil className="h-4 w-4" /> Edit</Button>}
            {deletable && <Button variant="ghost" size="icon" onClick={handleDelete} aria-label="Delete task"><Trash2 className="h-4 w-4 text-destructive" /></Button>}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {archived && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">This project is archived — read-only</p>}
          <div>
            <h2 className="text-xl font-bold leading-tight">{task.title}</h2>
            {task.description && <p className="mt-2 text-sm text-muted-foreground whitespace-pre-wrap">{task.description}</p>}
            {task.status === 'done' && <p className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" />{task.completedBy ? `Completed by ${task.completedBy.name}` : 'Completed'}{task.completedAt ? ` · ${format(new Date(task.completedAt), 'MMM d, yyyy')}` : ''}</p>}
            {task.completionHistory && task.completionHistory.length > 0 && (
              <div className="mt-3 rounded-md border px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completion history</p>
                <ul className="mt-1.5 space-y-1">
                  {[...task.completionHistory].sort((a, b) => +new Date(b.at) - +new Date(a.at)).map((h, i) => (
                    <li key={`${h.at}-${i}`} className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      {h.action === 'completed' ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
                      <span>{h.action === 'completed' ? 'Completed' : 'Reopened'}{h.by ? ` by ${h.by.name}` : ''} · {format(new Date(h.at), 'MMM d, yyyy, h:mm a')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Status</Label><Select value={task.status} disabled={!editable} onChange={(e) => { void handleStatusChange(e.target.value); }}>{TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></div>
            <div className="space-y-1.5"><Label>Priority</Label><Select value={task.priority} disabled={!editable} onChange={(e) => patch({ priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select></div>
            <div className="space-y-1.5">
              <Label>Due date</Label>
              <Input type="date" value={dueDateLocal} min={minDueDate} disabled={!editable} aria-invalid={!!dueDateError || undefined} onChange={(e) => handleDueDateChange(e.target.value)} onBlur={handleDueDateBlur} />
              {dueDateError && <p className="text-sm text-destructive" role="alert">{dueDateError}</p>}
            </div>
            <div className="space-y-1.5"><Label>Current priority</Label><div className="pt-1"><PriorityChip priority={task.priority} /></div></div>
          </div>
          {!editable && !archived && <p className="text-xs text-muted-foreground">You can edit tasks assigned to you.</p>}
          <div>
            <p className="text-sm font-medium mb-2">Assignees</p>
            {!archived && canReassignTask(task, userId, myRole) ? (
              <AssigneePicker
                projectId={task.projectId}
                project={project}
                workspaceMembers={workspaceMembers}
                selectedIds={task.assignees.map((a) => a.id)}
                onChange={(ids) => void patch({ assigneeIds: ids })}
                canManageProjectMembers={isAdmin}
              />
            ) : (
              <div className="flex flex-wrap gap-2">{task.assignees.map((a) => <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2 py-1 text-xs"><UserAvatar name={a.name} avatarUrl={a.avatarUrl} className="h-5 w-5" />{a.name}</span>)}{task.assignees.length === 0 && <span className="text-sm text-muted-foreground">Unassigned</span>}</div>
            )}
          </div>
          {task.labels.length > 0 && <div className="flex flex-wrap gap-1">{task.labels.map((l) => <Badge key={l} variant="secondary">{l}</Badge>)}</div>}
          <div>
            <p className="text-sm font-medium mb-2">Subtasks ({task.subtasks.filter((s) => s.done).length}/{task.subtasks.length})</p>
            <div className="space-y-1.5">
              {task.subtasks.map((s) => (
                <label key={s.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent">
                  <input type="checkbox" checked={s.done} disabled={!editable} onChange={(e) => handleToggleSubtask(s.id, e.target.checked)} className="h-4 w-4 accent-indigo-600 disabled:opacity-50" />
                  <span className={s.done ? 'line-through text-muted-foreground' : ''}>{s.title}</span>
                </label>
              ))}
              {editable && <div className="flex gap-2"><Input value={newSubtask} onChange={(e) => setNewSubtask(e.target.value)} placeholder="Add subtask..." onKeyDown={(e) => e.key === 'Enter' && handleAddSubtask()} /><Button size="sm" onClick={handleAddSubtask}><Plus className="h-4 w-4" /> Add</Button></div>}
            </div>
          </div>
          <Tabs defaultValue="comments">
            <TabsList className="w-full"><TabsTrigger value="comments" className="flex-1">Comments</TabsTrigger><TabsTrigger value="attachments" className="flex-1">Attachments</TabsTrigger><TabsTrigger value="activity" className="flex-1">Activity</TabsTrigger></TabsList>
            <TabsContent value="comments">
              <div className="space-y-3 mt-3">
                {comments?.filter((c) => !hiddenCommentIds.includes(c.id)).map((c) => (
                  <div key={c.id} className="flex gap-2.5"><UserAvatar name={c.author.name} avatarUrl={c.author.avatarUrl} className="h-8 w-8 shrink-0" /><div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-sm"><span className="font-semibold">{c.author.name}</span> <span className="text-xs text-muted-foreground">{format(new Date(c.createdAt), 'MMM d, h:mm a')}</span>{!archived && (c.author.id === userId || isAdmin) && <Button variant="ghost" size="icon" className="ml-auto h-6 w-6" aria-label="Delete comment" onClick={() => handleDeleteComment(c)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>}</p><p className="text-sm mt-0.5">{renderMentions(c.body, mentionedNamesFor(c))}</p></div></div>
                ))}
                {(!comments || comments.filter((c) => !hiddenCommentIds.includes(c.id)).length === 0) && <p className="text-sm text-muted-foreground">No comments yet. Start the discussion.</p>}
                {archived
                  ? <p className="text-sm text-muted-foreground">This project is archived — comments are read-only.</p>
                  : (
                    <div className="space-y-2">
                      <div className="relative">
                        <Textarea ref={textareaRef} value={commentBody} onChange={onCommentChange} onKeyDown={onCommentKeyDown} placeholder="Write a comment... type @ to mention a project member" rows={3} />
                        {mentionQuery !== null && mentionOptions.length > 0 && (
                          <div className="absolute bottom-full left-0 z-10 mb-1 max-h-56 w-full overflow-y-auto rounded-md border bg-popover shadow-lg" role="listbox" aria-label="Mention suggestions">
                            {mentionOptions.map((m, i) => (
                              <button key={m.id} type="button" role="option" aria-selected={i === mentionIndex} onMouseDown={(e) => { e.preventDefault(); selectMention(m); }} className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${i === mentionIndex ? 'bg-accent' : 'hover:bg-accent'}`}>
                                <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-6 w-6" />
                                <span className="min-w-0"><span className="block truncate font-medium">{m.name}</span><span className="block truncate text-xs text-muted-foreground">{m.email}</span></span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <Button size="sm" onClick={handleComment} disabled={commenting}><Send className="h-4 w-4" /> Post comment</Button>
                    </div>
                  )}
              </div>
            </TabsContent>
            <TabsContent value="attachments">
              <div className="space-y-2 mt-3">
                {attachments?.map((a) => {
                  const uploaderId = a.uploadedById ?? a.uploadedBy?.id;
                  const canDeleteAttachment = !archived && (isAdmin || (!!userId && uploaderId === userId));
                  return (
                    <div key={a.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><button type="button" onClick={() => handleOpenAttachment(a.id)} className="flex-1 truncate text-left hover:underline">{a.fileName ?? a.name ?? 'Attachment'}</button>{a.size != null && <span className="text-xs text-muted-foreground">{Math.round(a.size / 1024)} KB</span>}{canDeleteAttachment && <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Delete attachment" disabled={deletingAttachmentId === a.id} onClick={() => handleDeleteAttachment(a.id)}>{deletingAttachmentId === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 text-destructive" />}</Button>}</div>
                  );
                })}
                {pendingUpload && (
                  <div className="rounded-md border px-3 py-2 text-sm">
                    <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /><span className="flex-1 truncate">{pendingUpload.name}</span><span className="text-xs text-muted-foreground">{pendingUpload.progress}%</span></p>
                    <div className="mt-2 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: `${pendingUpload.progress}%` }} /></div>
                  </div>
                )}
                {(!attachments || attachments.length === 0) && !pendingUpload && <p className="text-sm text-muted-foreground">No attachments yet.</p>}
                {editable && <label className={`inline-flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm hover:bg-accent ${pendingUpload ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}><Paperclip className="h-4 w-4" /> Upload file<input type="file" className="hidden" onChange={handleFile} disabled={!!pendingUpload} /></label>}
              </div>
            </TabsContent>
            <TabsContent value="activity">
              <div className="space-y-2 mt-3">
                {recentActivity.map((a) => {
                  const target = activityTarget(a);
                  const content = (<><span className="text-foreground">{a.actor?.name ? `${a.actor.name} — ` : ''}{a.message ?? a.action ?? 'Activity'}</span> · {format(new Date(a.createdAt), 'MMM d, h:mm a')}</>);
                  return target
                    ? <p key={a.id} className="text-sm text-muted-foreground"><Link to={target} className="hover:underline">{content}</Link></p>
                    : <p key={a.id} className="text-sm text-muted-foreground">{content}</p>;
                })}
                {recentActivity.length === 0 && <p className="text-sm text-muted-foreground">No activity recorded.</p>}
                <Button variant="ghost" size="sm" asChild><Link to={`/app/activity?projectId=${task.projectId}`}>View all activity</Link></Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </aside>
    </div>
  );
}
