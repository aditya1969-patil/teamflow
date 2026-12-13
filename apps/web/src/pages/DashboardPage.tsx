import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, FolderKanban, ListTodo, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PriorityChip } from '@/components/board/TaskCard';
import { useGetDashboardQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppSelector } from '@/store';
import { UserAvatar } from '@/components/ui/avatar';
import { activityTarget, taskDeepLink } from '@/lib/utils';
import type { TaskDTO } from '@/lib/types';

function TaskRow({ task }: { task: TaskDTO }) {
  return (
    <Link to={taskDeepLink(task.projectId, task.id)} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 hover:bg-accent">
      <span className="min-w-0"><span className="block truncate text-sm font-medium">{task.title}</span>{task.dueDate && <span className="text-xs text-muted-foreground">{format(new Date(task.dueDate), 'MMM d, yyyy')}</span>}</span>
      <PriorityChip priority={task.priority} />
    </Link>
  );
}
export function DashboardPage() {
  const user = useAppSelector((s) => s.auth.user);
  const hiddenTaskIds = useAppSelector((s) => s.ui.hiddenTaskIds);
  const { activeId, active, workspaces, isLoading: workspacesLoading } = useActiveWorkspace();
  const { data, isLoading, isError } = useGetDashboardQuery(activeId ?? '', { skip: !activeId });
  // BUG-7: zero workspaces is an empty state, not endless loading.
  if (!workspacesLoading && workspaces.length === 0) return (
    <div className="mx-auto max-w-md rounded-lg border border-dashed p-10 text-center">
      <FolderKanban className="mx-auto h-10 w-10 text-muted-foreground" />
      <h1 className="mt-3 text-xl font-bold">No workspace yet</h1>
      <p className="mt-1 text-sm text-muted-foreground">Create a workspace to start managing projects with your team.</p>
      <Button className="mt-4" asChild><Link to="/onboarding/create-workspace">Create workspace</Link></Button>
    </div>
  );
  if (workspacesLoading || isLoading || !activeId) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-64" /></div>;
  if (isError || !data) return <div className="rounded-lg border p-6 text-center"><p className="text-sm text-muted-foreground">Could not load your dashboard.</p><Button className="mt-3" onClick={() => window.location.reload()}>Retry</Button></div>;
  const stats = [
    { label: 'Total tasks', value: data.stats.totalTasks, icon: ListTodo },
    { label: 'Completed', value: data.stats.completedTasks, icon: CheckCircle2 },
    { label: 'Overdue', value: data.stats.overdueTasks, icon: AlertTriangle },
    { label: 'Active projects', value: data.stats.activeProjects, icon: FolderKanban },
  ];
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Welcome back{user ? `, ${user.name.split(' ')[0]}` : ''}</h1><p className="text-sm text-muted-foreground">Here is what is happening in {active?.name ?? 'your workspace'}.</p></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ label, value, icon: Icon }) => (
          <Card key={label}><CardContent className="flex items-center gap-3 p-5"><span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span><div><p className="text-2xl font-bold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div></CardContent></Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader><CardTitle>My tasks</CardTitle></CardHeader><CardContent className="space-y-4">
          {(['today', 'upcoming', 'overdue'] as const).map((group) => (
            <div key={group}><p className="mb-2 flex items-center gap-2 text-sm font-semibold capitalize">{group} <Badge variant={group === 'overdue' && data.myTasks.overdue.length ? 'destructive' : 'secondary'}>{data.myTasks[group].filter((t) => !hiddenTaskIds.includes(t.id)).length}</Badge></p>
              <div className="space-y-1.5">{data.myTasks[group].filter((t) => !hiddenTaskIds.includes(t.id)).map((t) => <TaskRow key={t.id} task={t} />)}{data.myTasks[group].filter((t) => !hiddenTaskIds.includes(t.id)).length === 0 && <p className="text-sm text-muted-foreground">Nothing here. Nice.</p>}</div></div>
          ))}
        </CardContent></Card>
        <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle>Recent activity</CardTitle><Button variant="outline" size="sm" asChild><Link to="/app/activity">View all <ArrowRight className="h-4 w-4" /></Link></Button></CardHeader><CardContent>
          <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
            {data.recentActivity.slice(0, 10).map((a) => { const target = activityTarget(a); const actor = a.actor ?? a.user; const row = (<div className="flex gap-2.5 text-sm">{actor && <UserAvatar name={actor.name} avatarUrl={actor.avatarUrl} className="h-7 w-7 shrink-0" />}<div className="min-w-0"><p>{actor?.name ? <><span className="font-medium">{actor.name}</span> — </> : null}{a.message ?? a.action ?? 'Activity'}</p><p className="text-xs text-muted-foreground">{format(new Date(a.createdAt), 'MMM d, h:mm a')}</p></div></div>); return target ? <Link key={a.id} to={target} className="block rounded-md px-1 py-0.5 hover:bg-accent">{row}</Link> : <div key={a.id}>{row}</div>; })}
            {data.recentActivity.length === 0 && <p className="text-sm text-muted-foreground">No activity yet.</p>}
          </div>
          <Button variant="outline" className="mt-4 w-full" asChild><Link to="/app/activity">View all activity <ArrowRight className="h-4 w-4" /></Link></Button>
        </CardContent></Card>
      </div>
      <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle>Projects</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/app/projects">View all <ArrowRight className="h-4 w-4" /></Link></Button></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.projectSummaries.map((p) => (
            <Link key={p.id} to={`/app/projects/${p.id}`} className="rounded-lg border p-4 hover:bg-accent">
              <p className="font-medium">{p.name}</p>{p.description && <p className="mt-0.5 truncate text-sm text-muted-foreground">{p.description}</p>}
              <div className="mt-3 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, p.progress))}%` }} /></div>
              <p className="mt-1.5 text-xs text-muted-foreground">{Math.round(p.progress)}% complete</p>
            </Link>
          ))}
          {data.projectSummaries.length === 0 && <p className="text-sm text-muted-foreground">No projects yet. <Link to="/app/projects" className="text-primary hover:underline">Create your first project</Link>.</p>}
        </CardContent></Card>
    </div>
  );
}
