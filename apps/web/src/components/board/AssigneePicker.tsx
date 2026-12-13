import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, Loader2, Search, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import { useUpdateProjectMutation } from '@/store/api';
import { apiErrorMessage, assigneePickerOptions } from '@/lib/utils';
import type { MemberDTO, ProjectDTO } from '@/lib/types';

/**
 * Assignee picker over ALL workspace members (searchable by name/email).
 * Project members toggle as assignees. Workspace members not in the project
 * are badged "Not in project": Owner/Admin get "Add to project", which adds
 * them via the project-members API and selects them as assignee in one flow;
 * Members see them disabled with a hint (project-member management is Admin+).
 * Assignment stays project-scoped — the server rejects non-project assignees.
 */
export function AssigneePicker({
  projectId,
  project,
  workspaceMembers,
  selectedIds,
  onChange,
  canManageProjectMembers,
  disabled = false,
}: {
  projectId: string;
  project: ProjectDTO | null | undefined;
  workspaceMembers: MemberDTO[] | undefined;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  canManageProjectMembers: boolean;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [updateProject] = useUpdateProjectMutation();

  const options = useMemo(() => assigneePickerOptions(project, workspaceMembers), [project, workspaceMembers]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options; // empty search: full list, project members first
    return options.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q));
  }, [options, search]);

  const toggle = (id: string) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  const addToProjectAndSelect = async (id: string, name: string) => {
    const currentMemberIds = project?.memberIds ?? options.filter((o) => o.inProject).map((o) => o.id);
    setAddingId(id);
    try {
      await updateProject({ id: projectId, memberIds: [...new Set([...currentMemberIds, id])] }).unwrap();
      if (!selectedIds.includes(id)) onChange([...selectedIds, id]);
      toast.success(`${name || 'Member'} added to project and assigned`);
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not add member to project'));
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or email..."
          className="pl-9"
          aria-label="Search assignees"
          disabled={disabled}
        />
      </div>
      <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-1.5" role="listbox" aria-label="Assignees">
        {filtered.map((m) => {
          const selected = selectedIds.includes(m.id);
          const displayName = m.name || m.email;
          return (
            <div
              key={m.id}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${selected ? 'bg-primary/10' : ''} ${m.inProject ? '' : 'opacity-90'}`}
            >
              <UserAvatar name={displayName} avatarUrl={m.avatarUrl} className="h-6 w-6 shrink-0" />
              <span className="min-w-0 flex-1 text-left leading-tight">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{displayName}</span>
                  {!m.inProject && <Badge variant="warning" className="shrink-0 px-1.5 py-0 text-[10px]">Not in project</Badge>}
                </span>
                {m.name && m.email && <span className="block truncate text-xs text-muted-foreground">{m.email}</span>}
              </span>
              {m.inProject ? (
                <Button
                  type="button"
                  size="sm"
                  variant={selected ? 'default' : 'outline'}
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => toggle(m.id)}
                  className="shrink-0"
                >
                  {selected && <Check className="h-3.5 w-3.5" />}
                  {selected ? 'Assigned' : 'Assign'}
                </Button>
              ) : canManageProjectMembers ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled || addingId !== null}
                  onClick={() => void addToProjectAndSelect(m.id, displayName)}
                  className="shrink-0"
                >
                  {addingId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                  Add to project
                </Button>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground">Ask an admin to add</span>
              )}
            </div>
          );
        })}
        {options.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">No workspace members yet — invite teammates to assign tasks.</p>
        )}
        {options.length > 0 && filtered.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">No workspace members match &quot;{search}&quot;. Try a name or email.</p>
        )}
      </div>
    </div>
  );
}
