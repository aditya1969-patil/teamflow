import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetAnalyticsQuery } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { TASK_STATUSES } from '@/lib/types';

const STATUS_COLORS: Record<string, string> = { todo: '#94a3b8', 'in-progress': '#6366f1', review: '#f59e0b', done: '#10b981' };
export function AnalyticsPage() {
  const { activeId, workspaces, isLoading: wsLoading } = useActiveWorkspace();
  const { data, isLoading, isError } = useGetAnalyticsQuery(activeId ?? '', { skip: !activeId });
  if (!wsLoading && workspaces.length === 0) return (<div className="mx-auto max-w-md rounded-lg border border-dashed p-10 text-center"><h1 className="text-xl font-bold">No workspace yet</h1><p className="mt-1 text-sm text-muted-foreground">Create a workspace to see analytics.</p><Button className="mt-4" asChild><Link to="/onboarding/create-workspace">Create workspace</Link></Button></div>);
  if (isLoading || !activeId) return <div className="space-y-4"><Skeleton className="h-8 w-48" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-80" /><Skeleton className="h-80" /></div></div>;
  if (isError || !data) return <p className="text-sm text-muted-foreground">Could not load analytics.</p>;
  const statusData = data.byStatus.map((s) => ({ name: TASK_STATUSES.find((x) => x.value === s.status)?.label ?? s.status, value: s.count, status: s.status }));
  const hasStatus = statusData.some((s) => s.value > 0);
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold">Analytics</h1><p className="text-sm text-muted-foreground">Workspace productivity at a glance.</p></div>
      <Card><CardContent className="flex items-center gap-3 p-5"><span className="flex h-10 w-10 items-center justify-center rounded-md bg-destructive/10 text-destructive"><AlertTriangle className="h-5 w-5" /></span><div><p className="text-2xl font-bold">{data.overdue}</p><p className="text-xs text-muted-foreground">Overdue tasks</p></div></CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Completed per week</CardTitle></CardHeader><CardContent>
          {data.completedPerWeek.length === 0 ? <p className="text-sm text-muted-foreground">No completions yet.</p> : (
            <ResponsiveContainer width="100%" height={280}><BarChart data={data.completedPerWeek}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="week" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} /><Tooltip /><Bar dataKey="count" name="Completed" fill="#6366f1" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
          )}</CardContent></Card>
        <Card><CardHeader><CardTitle>Tasks by status</CardTitle></CardHeader><CardContent>
          {!hasStatus ? <p className="text-sm text-muted-foreground">No tasks yet.</p> : (
            <ResponsiveContainer width="100%" height={280}><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={60} outerRadius={100} paddingAngle={2}>{statusData.map((s) => <Cell key={s.status} fill={STATUS_COLORS[s.status]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer>
          )}</CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle>Team workload</CardTitle></CardHeader><CardContent>
        {data.workload.length === 0 ? <p className="text-sm text-muted-foreground">No workload data yet.</p> : (
          <ResponsiveContainer width="100%" height={300}><BarChart data={data.workload} layout="vertical"><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} /><YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12 }} /><Tooltip /><Legend /><Bar dataKey="open" name="Open" stackId="a" fill="#6366f1" /><Bar dataKey="completed" name="Completed" stackId="a" fill="#10b981" /></BarChart></ResponsiveContainer>
        )}</CardContent></Card>
    </div>
  );
}
