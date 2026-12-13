import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Activity, BarChart3, Bell, CalendarDays, CreditCard, FolderKanban, LayoutDashboard, LogOut, PanelLeft, Plus, Search, Settings, Users, X, CheckSquare } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/ui/avatar';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Logo } from '@/components/Logo';
import { useAppDispatch, useAppSelector } from '@/store';
import { toggleSidebar } from '@/store/uiSlice';
import { setActiveWorkspace } from '@/store/workspaceSlice';
import { logout as logoutAction } from '@/store/authSlice';
import { api, useGetUnreadCountQuery, useLogoutMutation, useSearchWorkspaceQuery } from '@/store/api';
import { taskDeepLink } from '@/lib/utils';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useSocket } from '@/hooks/useSocket';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const NAV = [
  { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/projects', label: 'Projects', icon: FolderKanban },
  { to: '/app/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/app/team', label: 'Team', icon: Users },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/activity', label: 'Activity', icon: Activity },
  { to: '/app/notifications', label: 'Notifications', icon: Bell },
  { to: '/app/billing', label: 'Billing', icon: CreditCard },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

function GlobalSearch() {
  const navigate = useNavigate();
  const { activeId } = useActiveWorkspace();
  const [q, setQ] = useState(''); const [debounced, setDebounced] = useState(''); const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const { data } = useSearchWorkspaceQuery({ workspaceId: activeId ?? '', q: debounced }, { skip: !activeId || debounced.length < 2 });
  const go = (path: string) => { setOpen(false); setQ(''); navigate(path); };
  return (
    <div ref={ref} className="relative hidden md:block w-full max-w-md">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder="Search tasks, projects, members..." className="pl-9" aria-label="Search" />
      {open && debounced.length >= 2 && (
        <div className="absolute z-50 mt-2 w-full rounded-md border bg-popover shadow-lg p-2 max-h-96 overflow-y-auto">
          {!data ? <p className="text-sm text-muted-foreground p-2">Searching...</p> : (
            <>
              {data.tasks.length === 0 && data.projects.length === 0 && data.members.length === 0 && <p className="text-sm text-muted-foreground p-2">No results for "{debounced}"</p>}
              {data.tasks.length > 0 && <div><p className="px-2 py-1 text-xs font-semibold text-muted-foreground">TASKS</p>{data.tasks.map((t) => <button key={t.id} onClick={() => go(taskDeepLink(t.projectId, t.id))} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"><CheckSquare className="h-4 w-4 shrink-0" />{t.title}</button>)}</div>}
              {data.projects.length > 0 && <div><p className="px-2 py-1 text-xs font-semibold text-muted-foreground">PROJECTS</p>{data.projects.map((p) => <button key={p.id} onClick={() => go(`/app/projects/${p.id}`)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"><FolderKanban className="h-4 w-4 shrink-0" />{p.name}</button>)}</div>}
              {data.members.length > 0 && <div><p className="px-2 py-1 text-xs font-semibold text-muted-foreground">MEMBERS</p>{data.members.map((m) => <button key={m.id} onClick={() => go('/app/team')} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"><UserAvatar name={m.user.name} avatarUrl={m.user.avatarUrl} className="h-6 w-6" />{m.user.name}</button>)}</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function AppLayout() {
  useSocket();
  const dispatch = useAppDispatch(); const navigate = useNavigate();
  const collapsed = useAppSelector((s) => s.ui.sidebarCollapsed);
  const user = useAppSelector((s) => s.auth.user);
  const { workspaces, active } = useActiveWorkspace();
  const { data: unread } = useGetUnreadCountQuery();
  const [doLogout] = useLogoutMutation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const handleLogout = async () => { try { await doLogout().unwrap(); } catch { /* ignore */ } dispatch(setActiveWorkspace(null)); dispatch(logoutAction()); dispatch(api.util.resetApiState()); navigate('/login'); };
  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 h-16 border-b">
        <Logo showWordmark={!collapsed} />
      </div>
      <div className="px-3 py-3 border-b">
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" className="w-full justify-start">{collapsed ? (active?.name?.[0] ?? 'W') : (active?.name ?? 'Select workspace')}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
            {workspaces.map((w) => <DropdownMenuItem key={w.id} onClick={() => dispatch(setActiveWorkspace(w.id))}>{w.name}{w.id === active?.id ? ' (active)' : ''}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/onboarding/create-workspace')}><Plus className="h-4 w-4" /> New workspace</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <nav className="flex-1 space-y-1 px-3 py-3 overflow-y-auto" aria-label="Main">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} onClick={() => setMobileOpen(false)} className={({ isActive }) => cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground', collapsed && 'justify-center px-2')} title={label}>
            <Icon className="h-5 w-5 shrink-0" />{!collapsed && <span>{label}</span>}
            {label === 'Notifications' && (unread?.count ?? 0) > 0 && !collapsed && <span className="ml-auto rounded-full bg-destructive px-1.5 text-xs text-white">{unread?.count}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="border-t px-3 py-3">
        <div className={cn('flex items-center gap-3 px-2', collapsed && 'justify-center')}>
          {user && <UserAvatar name={user.name} avatarUrl={user.avatarUrl} />}
          {!collapsed && user && <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{user.name}</p><p className="truncate text-xs text-muted-foreground">{user.email}</p></div>}
          <Button variant="ghost" size="icon" onClick={handleLogout} aria-label="Log out"><LogOut className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
  return (
    <div className="flex min-h-screen bg-background">
      <aside className={cn('hidden md:flex shrink-0 flex-col border-r bg-card transition-all', collapsed ? 'w-[72px]' : 'w-64')}>{sidebar}</aside>
      {mobileOpen && <div className="fixed inset-0 z-50 md:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} /><aside className="absolute left-0 top-0 h-full w-64 bg-card shadow-lg"><Button variant="ghost" size="icon" className="absolute right-2 top-2" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></Button>{sidebar}</aside></div>}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-background/95 backdrop-blur px-4">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><PanelLeft className="h-5 w-5" /></Button>
          <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={() => dispatch(toggleSidebar())} aria-label="Toggle sidebar"><PanelLeft className="h-5 w-5" /></Button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => navigate('/app/notifications')} aria-label="Notifications" className="relative"><Bell className="h-5 w-5" />{(unread?.count ?? 0) > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] text-white">{unread?.count}</span>}</Button>
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6 pb-20 md:pb-6"><Outlet /></main>
      </div>
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex justify-around border-t bg-card py-2 md:hidden" aria-label="Mobile">
        {NAV.slice(0, 5).map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 text-[10px]', isActive ? 'text-primary' : 'text-muted-foreground')}><Icon className="h-5 w-5" />{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}
