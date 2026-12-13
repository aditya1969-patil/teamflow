import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, FolderKanban, Globe, Lock, MoreVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { createProjectSchema, type ProjectValues } from '@/lib/schemas';
import { useGetProjectsQuery, useCreateProjectMutation, useUpdateProjectMutation, useDeleteProjectMutation, useArchiveProjectMutation, useGetMembersQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { apiErrorMessage, isAdminRole, memberAvatarUrl, memberEmail, memberName, memberUserId, toastApiError } from '@/lib/utils';
import { useConfirm } from '@/components/ConfirmProvider';
import type { ProjectDTO } from '@/lib/types';

const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
export function ProjectsPage() {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { activeId, myRole } = useActiveWorkspace();
  const isAdmin = isAdminRole(myRole);
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('');
  const [modalOpen, setModalOpen] = useState(false); const [editing, setEditing] = useState<ProjectDTO | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const { data, isLoading } = useGetProjectsQuery({ workspaceId: activeId ?? '', search: search || undefined, status: status || undefined }, { skip: !activeId });
  const { data: members } = useGetMembersQuery(activeId ?? '', { skip: !activeId || !isAdmin });
  const [createProject, { isLoading: creating }] = useCreateProjectMutation();
  const [updateProject] = useUpdateProjectMutation(); const [deleteProject] = useDeleteProjectMutation(); const [archiveProject] = useArchiveProjectMutation();
  const form = useForm<ProjectValues>({ resolver: zodResolver(createProjectSchema), defaultValues: { name: '', description: '', color: COLORS[0], visibility: 'public', memberIds: [] } });
  const openCreate = () => { setEditing(null); setMemberSearch(''); form.reset({ name: '', description: '', color: COLORS[0], visibility: 'public', memberIds: [] }); setModalOpen(true); };
  const openEdit = (p: ProjectDTO) => { setEditing(p); setMemberSearch(''); form.reset({ name: p.name, description: p.description ?? '', color: p.color ?? COLORS[0], visibility: p.visibility ?? 'public', memberIds: p.memberIds ?? p.members?.map((m) => m.id) ?? [] }); setModalOpen(true); };
  const onSubmit = async (v: ProjectValues) => {
    try {
      if (editing) { await updateProject({ id: editing.id, name: v.name, description: v.description, color: v.color, visibility: v.visibility, memberIds: v.memberIds ?? [] }).unwrap(); toast.success('Project updated'); }
      else { await createProject({ workspaceId: activeId ?? '', name: v.name, description: v.description, color: v.color, visibility: v.visibility, memberIds: v.memberIds ?? [] }).unwrap(); toast.success('Project created'); }
      setModalOpen(false);
    } catch (e) { toastApiError(e, navigate); }
  };
  const handleDelete = async (p: ProjectDTO) => {
    const ok = await confirm({ title: `Delete "${p.name}"?`, description: 'This permanently deletes the project and all its tasks, comments, and attachments. This cannot be undone.', confirmLabel: 'Delete project', destructive: true });
    if (!ok) return;
    try { await deleteProject(p.id).unwrap(); toast.success('Project deleted'); } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  const handleArchive = async (p: ProjectDTO) => { try { await archiveProject(p.id).unwrap(); toast.success('Project archived'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  const handleUnarchive = async (p: ProjectDTO) => { try { await updateProject({ id: p.id, status: 'active' }).unwrap(); toast.success('Project unarchived'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  const progressOf = (p: ProjectDTO) => p.taskCounts ? (p.taskCounts.total ? Math.round((p.taskCounts.done / p.taskCounts.total) * 100) : 0) : (p.progress ?? (p.taskCount ? Math.round(((p.completedCount ?? 0) / p.taskCount) * 100) : 0));
  const selectedMemberIds = form.watch('memberIds') ?? [];
  const toggleMember = (id: string) => form.setValue('memberIds', selectedMemberIds.includes(id) ? selectedMemberIds.filter((x) => x !== id) : [...selectedMemberIds, id]);
  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const all = members ?? [];
    if (!q) return all;
    return all.filter((m) => memberName(m).toLowerCase().includes(q) || memberEmail(m).toLowerCase().includes(q));
  }, [members, memberSearch]);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Projects</h1><p className="text-sm text-muted-foreground">Manage your workspace projects.</p></div>{isAdmin && <Button onClick={openCreate}><Plus className="h-4 w-4" /> New project</Button>}</div>
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects..." className="pl-9" /></div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40" aria-label="Filter by status"><option value="">All statuses</option><option value="active">Active</option><option value="archived">Archived</option></Select>
      </div>
      {isLoading ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-36" />)}</div>
        : !data || data.items.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center"><FolderKanban className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-3 font-medium">No projects found</p><p className="text-sm text-muted-foreground">{isAdmin ? 'Create a project to start organizing work.' : 'Public projects and projects you belong to will appear here.'}</p>{isAdmin && <Button className="mt-4" onClick={openCreate}><Plus className="h-4 w-4" /> Create project</Button>}</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((p) => {
              const isArchived = p.status === 'archived' || p.archived;
              return (
                <div key={p.id} className="relative cursor-pointer rounded-lg border bg-card p-5 shadow-xs transition hover:border-primary/40 hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/app/projects/${p.id}`} className="flex min-w-0 items-center gap-2.5 after:absolute after:inset-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: p.color ?? '#6366f1' }} /><span className="truncate font-semibold hover:text-primary">{p.name}</span></Link>
                    {isAdmin && (
                      <div className="relative z-10">
                        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Project actions"><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /> Edit</DropdownMenuItem>
                            {isArchived
                              ? <DropdownMenuItem onClick={() => handleUnarchive(p)}><ArchiveRestore className="h-4 w-4" /> Unarchive</DropdownMenuItem>
                              : <DropdownMenuItem onClick={() => handleArchive(p)}><Archive className="h-4 w-4" /> Archive</DropdownMenuItem>}
                            <DropdownMenuItem destructive onClick={() => handleDelete(p)}><Trash2 className="h-4 w-4" /> Delete</DropdownMenuItem>
                          </DropdownMenuContent></DropdownMenu>
                      </div>
                    )}
                  </div>
                  {p.description && <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{p.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">{p.visibility === 'private' ? <Badge variant="secondary"><Lock className="mr-1 h-3 w-3" />Private</Badge> : <Badge variant="outline"><Globe className="mr-1 h-3 w-3" />Public</Badge>}{isArchived && <Badge variant="secondary">Archived</Badge>}</div>
                  <div className="mt-4 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${progressOf(p)}%` }} /></div>
                  <p className="mt-1.5 text-xs text-muted-foreground">{progressOf(p)}% complete{p.taskCounts ? ` · ${p.taskCounts.done}/${p.taskCounts.total} tasks` : p.taskCount != null ? ` · ${p.completedCount ?? 0}/${p.taskCount} tasks` : ''}</p>
                </div>
              );
            })}
          </div>
        )}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? 'Edit project' : 'Create project'}</DialogTitle><DialogDescription>{editing ? 'Update project details.' : 'A project groups related tasks on a board.'}</DialogDescription></DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="pname">Name *</Label><Input id="pname" placeholder="Website redesign" {...form.register('name')} />{form.formState.errors.name && <p className="text-sm text-destructive">{form.formState.errors.name.message}</p>}</div>
            <div className="space-y-2"><Label htmlFor="pdesc">Description</Label><Textarea id="pdesc" placeholder="What is this project about?" {...form.register('description')} /></div>
            <div className="space-y-2"><Label>Color</Label><div className="flex gap-2">{COLORS.map((c) => <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => form.setValue('color', c)} className={`h-8 w-8 rounded-full ${form.watch('color') === c ? 'ring-2 ring-offset-2 ring-primary' : ''}`} style={{ background: c }} />)}</div></div>
            <div className="space-y-2"><Label htmlFor="pvisibility">Visibility</Label>
              <Select id="pvisibility" value={form.watch('visibility') ?? 'public'} onChange={(e) => form.setValue('visibility', e.target.value as 'public' | 'private')} aria-label="Project visibility">
                <option value="public">Public — everyone in the workspace can see it</option>
                <option value="private">Private — only project members, admins and the owner</option>
              </Select>
              <p className="text-xs text-muted-foreground">{form.watch('visibility') === 'private' ? 'Only the project members below (plus admins and the owner) can see this project.' : 'Every workspace member can view this project and comment. Only admins can create tasks.'}</p>
            </div>
            <div className="space-y-2"><Label>Project members</Label>
              <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Search by name or email..." className="pl-9" aria-label="Search project members" /></div>
              <div className="flex flex-wrap gap-2">{filteredMembers.map((m) => { const uid = memberUserId(m); return <button key={m.id} type="button" onClick={() => toggleMember(uid)} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${selectedMemberIds.includes(uid) ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent'}`}><UserAvatar name={memberName(m)} avatarUrl={memberAvatarUrl(m)} className="h-5 w-5" /><span className="text-left leading-tight"><span className="block">{memberName(m)}</span><span className={`block text-[10px] ${selectedMemberIds.includes(uid) ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{memberEmail(m)}</span></span></button>; })}{(!members || members.length === 0) && <p className="text-sm text-muted-foreground">No members yet</p>}</div>
              <p className="text-xs text-muted-foreground">Project members can be assigned tasks. Public projects are visible to the whole workspace; private projects only to project members, admins and the owner.</p>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button><Button type="submit" disabled={creating}>{editing ? 'Save changes' : 'Create project'}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
