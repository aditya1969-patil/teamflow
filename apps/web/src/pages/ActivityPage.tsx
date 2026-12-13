import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { Activity as ActivityIcon, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import { useGetMembersQuery, useGetProjectsQuery, useGetWorkspaceActivityQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { activityTarget, memberEmail, memberName, memberUserId } from '@/lib/utils';
import type { ActivityDTO } from '@/lib/types';

const KNOWN_ACTIONS = [
  'task.created', 'task.updated', 'task.moved', 'task.deleted',
  'comment.added', 'comment.deleted', 'attachment.added', 'attachment.deleted',
  'project.created', 'project.updated', 'project.archived', 'project.deleted',
  'member.joined', 'member.removed', 'member.role_updated', 'workspace.updated',
];
const PAGE_SIZE = 20;

export function ActivityPage() {
  const { activeId } = useActiveWorkspace();
  const [searchParams] = useSearchParams();
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const { data: projects } = useGetProjectsQuery({ workspaceId: activeId ?? '' }, { skip: !activeId });
  const { data: members } = useGetMembersQuery(activeId ?? '', { skip: !activeId });
  const activityArgs = { workspaceId: activeId ?? '', limit: PAGE_SIZE, projectId: projectId || undefined, actorId: actorId || undefined, action: action || undefined };
  const { data, isLoading, isFetching } = useGetWorkspaceActivityQuery(
    { ...activityArgs, page },
    { skip: !activeId },
  );
  // Live head: page 1 stays subscribed even after "Load more", so a new
  // activity (socket invalidation) appears at the top without a refresh
  // instead of only shifting the already-loaded pages.
  const { data: headData } = useGetWorkspaceActivityQuery(
    { ...activityArgs, page: 1 },
    { skip: !activeId },
  );
  const filterKey = `${activeId ?? ''}|${projectId}|${actorId}|${action}`;
  const [accumulated, setAccumulated] = useState<{ key: string; items: ActivityDTO[] }>({ key: '', items: [] });
  useEffect(() => { setPage(1); }, [filterKey]);
  useEffect(() => {
    if (!data) return;
    setAccumulated((prev) => {
      const base = prev.key === filterKey && page > 1 ? prev.items : [];
      const merged = [...base];
      for (const item of data.items) if (!merged.some((x) => x.id === item.id)) merged.push(item);
      return { key: filterKey, items: merged };
    });
  }, [data, filterKey, page]);
  const items = useMemo(() => {
    const base = accumulated.key === filterKey ? accumulated.items : (data?.items ?? []);
    const head = headData?.items ?? [];
    if (head.length === 0) return base;
    const headIds = new Set(head.map((a) => a.id));
    return [...head, ...base.filter((a) => !headIds.has(a.id))];
  }, [accumulated, filterKey, data, headData]);
  const actionOptions = useMemo(() => Array.from(new Set([...KNOWN_ACTIONS, ...items.map((a) => a.action).filter((a): a is string => !!a)])).sort(), [items]);
  const hasMore = data ? page < data.totalPages : false;
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold">Activity</h1><p className="text-sm text-muted-foreground">Everything that happened in this workspace.</p></div>
      <div className="flex flex-wrap gap-2">
        <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-48" aria-label="Filter by project">
          <option value="">All projects</option>
          {projects?.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select value={actorId} onChange={(e) => setActorId(e.target.value)} className="w-52" aria-label="Filter by member">
          <option value="">All members</option>
          {members?.map((m) => <option key={m.id} value={memberUserId(m)}>{memberName(m)} ({memberEmail(m)})</option>)}
        </Select>
        <Select value={action} onChange={(e) => setAction(e.target.value)} className="w-48" aria-label="Filter by action">
          <option value="">All actions</option>
          {actionOptions.map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
      </div>
      {isLoading ? <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        : items.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center"><ActivityIcon className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-3 font-medium">No activity yet</p><p className="text-sm text-muted-foreground">Actions in this workspace will appear here.</p></div>
        ) : (
          <div className="space-y-2">
            {items.map((a) => {
              const target = activityTarget(a);
              const actor = a.actor ?? a.user;
              return (
                <div key={a.id} className="flex items-start gap-3 rounded-lg border bg-card px-4 py-3">
                  {actor ? <UserAvatar name={actor.name} avatarUrl={actor.avatarUrl} className="h-8 w-8 shrink-0" /> : <ActivityIcon className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{actor?.name ? <><span className="font-semibold">{actor.name}</span> — </> : null}{a.message ?? a.action ?? 'Activity'}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {format(new Date(a.createdAt), 'MMM d, yyyy · h:mm a')}
                      {a.action && <Badge variant="secondary" className="text-[10px]">{a.action}</Badge>}
                      {a.visibility === 'audit' && <Badge variant="outline" className="text-[10px]">Audit</Badge>}
                    </p>
                  </div>
                  {target && <Button variant="ghost" size="sm" asChild className="shrink-0"><Link to={target}>Open <ArrowRight className="h-4 w-4" /></Link></Button>}
                </div>
              );
            })}
          </div>
        )}
      {hasMore && <div className="text-center"><Button variant="outline" onClick={() => setPage((p) => p + 1)} disabled={isFetching}>{isFetching ? 'Loading...' : 'Load more'}</Button></div>}
    </div>
  );
}
