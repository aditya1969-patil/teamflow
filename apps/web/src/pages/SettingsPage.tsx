import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Moon, Sun, Monitor, Trash2, Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppDispatch, useAppSelector } from '@/store';
import { setUser } from '@/store/authSlice';
import { setTheme, type Theme } from '@/store/uiSlice';
import { useUpdateMeMutation, useUpdateWorkspaceMutation, useDeleteWorkspaceMutation, useUploadAvatarMutation, useDeleteAvatarMutation } from '@/store/api';
import { UserAvatar } from '@/components/ui/avatar';
import { setActiveWorkspace } from '@/store/workspaceSlice';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { apiErrorMessage, cn } from '@/lib/utils';
import { useConfirm } from '@/components/ConfirmProvider';

interface NotifPrefs { taskAssigned: boolean; mentions: boolean; dueReminders: boolean; weeklyDigest: boolean }
const PREF_KEY = 'teamflow-notif-prefs';
function loadPrefs(): NotifPrefs { try { return { taskAssigned: true, mentions: true, dueReminders: true, weeklyDigest: false, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') }; } catch { return { taskAssigned: true, mentions: true, dueReminders: true, weeklyDigest: false }; } }
function Toggle({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc: string }) {
  return <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5"><div><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{desc}</p></div><button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted-foreground/30')}><span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} /></button></div>;
}
export function SettingsPage() {
  const confirm = useConfirm();
  const dispatch = useAppDispatch(); const navigate = useNavigate();
  const user = useAppSelector((s) => s.auth.user); const theme = useAppSelector((s) => s.ui.theme);
  const { active, myRole, workspaces, refetch: refetchWorkspaces } = useActiveWorkspace();
  const [name, setName] = useState(user?.name ?? ''); const [wsName, setWsName] = useState('');
  const [prefs, setPrefs] = useState<NotifPrefs>(loadPrefs);
  const [updateMe, { isLoading: savingProfile }] = useUpdateMeMutation();
  const [updateWs] = useUpdateWorkspaceMutation(); const [deleteWs] = useDeleteWorkspaceMutation();
  const [uploadAvatar, { isLoading: uploadingAvatar }] = useUploadAvatarMutation(); const [deleteAvatar] = useDeleteAvatarMutation();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setName(user?.name ?? ''); }, [user]);
  useEffect(() => { setWsName(active?.name ?? ''); }, [active]);
  const saveProfile = async () => { if (name.trim().length < 2) { toast.error('Name is too short'); return; } try { const u = await updateMe({ name: name.trim() }).unwrap(); dispatch(setUser(u)); toast.success('Profile updated'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  const saveWs = async () => { if (!active) return; try { await updateWs({ id: active.id, name: wsName.trim() }).unwrap(); toast.success('Workspace renamed'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  const handleDeleteWs = async () => {
    if (!active) return;
    const ok = await confirm({ title: `Delete workspace "${active.name}"?`, description: 'This permanently removes all projects, tasks, and members in this workspace. This cannot be undone.', confirmLabel: 'Delete workspace', destructive: true });
    if (!ok) return;
    try {
      const deletedId = active.id;
      await deleteWs(deletedId).unwrap(); toast.success('Workspace deleted');
      // BUG-7: go to a remaining workspace's dashboard when one exists.
      const res = await refetchWorkspaces();
      const remaining = (res.data ?? workspaces).filter((w) => w.id !== deletedId);
      if (remaining.length > 0) { dispatch(setActiveWorkspace(remaining[0].id)); navigate('/app/dashboard'); }
      else { dispatch(setActiveWorkspace(null)); navigate('/onboarding/create-workspace'); }
    } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast.error('Please choose an image file'); return; }
    if (f.size > 2 * 1024 * 1024) { toast.error('Image must be 2 MB or smaller'); return; }
    try { const u = await uploadAvatar(f).unwrap(); dispatch(setUser(u)); toast.success('Avatar updated'); } catch (err) { toast.error(apiErrorMessage(err)); }
  };
  const handleRemoveAvatar = async () => { try { const u = await deleteAvatar().unwrap(); dispatch(setUser(u)); toast.success('Avatar removed'); } catch (err) { toast.error(apiErrorMessage(err)); } };
  const updatePref = (key: keyof NotifPrefs, v: boolean) => { const next = { ...prefs, [key]: v }; setPrefs(next); localStorage.setItem(PREF_KEY, JSON.stringify(next)); };
  const themeOptions: Array<{ value: Theme; label: string; icon: typeof Sun }> = [{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }, { value: 'system', label: 'System', icon: Monitor }];
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold">Settings</h1><p className="text-sm text-muted-foreground">Manage your profile, workspace, and preferences.</p></div>
      <Tabs defaultValue="profile" className="max-w-2xl">
        <TabsList><TabsTrigger value="profile">Profile</TabsTrigger><TabsTrigger value="workspace">Workspace</TabsTrigger><TabsTrigger value="appearance">Appearance</TabsTrigger><TabsTrigger value="notifications">Notifications</TabsTrigger></TabsList>
        <TabsContent value="profile"><Card><CardHeader><CardTitle>Profile</CardTitle><CardDescription>Your name appears to teammates across TeamFlow.</CardDescription></CardHeader><CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            {user && <UserAvatar name={user.name} avatarUrl={user.avatarUrl} className="h-20 w-20 text-lg" />}
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => avatarInputRef.current?.click()} disabled={uploadingAvatar}><Camera className="h-4 w-4" /> {uploadingAvatar ? 'Uploading...' : 'Upload photo'}</Button>
                {user?.avatarUrl && <Button variant="ghost" size="sm" onClick={handleRemoveAvatar}>Remove</Button>}
              </div>
              <p className="text-xs text-muted-foreground">PNG or JPG, up to 2 MB.</p>
              <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarFile} aria-label="Upload avatar" />
            </div>
          </div>
          <div className="space-y-2"><Label htmlFor="sname">Full name</Label><Input id="sname" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-2"><Label>Email</Label><Input value={user?.email ?? ''} disabled /></div>
          <Button onClick={saveProfile} disabled={savingProfile}>Save profile</Button>
          <p className="text-sm text-muted-foreground">To change your password, log out and use "Forgot password" on the login page to receive a secure reset link.</p>
        </CardContent></Card></TabsContent>
        <TabsContent value="workspace"><Card><CardHeader><CardTitle>Workspace</CardTitle><CardDescription>Settings for {active?.name ?? 'your workspace'}.</CardDescription></CardHeader><CardContent className="space-y-4">
          <div className="space-y-2"><Label htmlFor="wsname">Workspace name</Label><Input id="wsname" value={wsName} onChange={(e) => setWsName(e.target.value)} disabled={myRole === 'member'} /></div>
          {myRole !== 'member' ? <Button onClick={saveWs}>Rename workspace</Button> : <p className="text-sm text-muted-foreground">Only workspace owners and admins can rename this workspace.</p>}
          {myRole === 'owner' && <div className="rounded-md border border-destructive/40 p-4"><p className="font-medium text-destructive">Danger zone</p><p className="mt-1 text-sm text-muted-foreground">Deleting this workspace removes all projects, tasks, and members. This cannot be undone.</p><Button variant="destructive" className="mt-3" onClick={handleDeleteWs}><Trash2 className="h-4 w-4" /> Delete workspace</Button></div>}
        </CardContent></Card></TabsContent>
        <TabsContent value="appearance"><Card><CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Choose how TeamFlow looks.</CardDescription></CardHeader><CardContent>
          <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">{themeOptions.map(({ value, label, icon: Icon }) => <button key={value} role="radio" aria-checked={theme === value} onClick={() => dispatch(setTheme(value))} className={cn('flex flex-col items-center gap-2 rounded-lg border p-4 hover:bg-accent', theme === value && 'border-primary ring-2 ring-primary/30')}><Icon className="h-6 w-6" /><span className="text-sm font-medium">{label}</span></button>)}</div>
        </CardContent></Card></TabsContent>
        <TabsContent value="notifications"><Card><CardHeader><CardTitle>Notification preferences</CardTitle><CardDescription>Saved on this device.</CardDescription></CardHeader><CardContent className="space-y-2">
          <Toggle label="Task assignments" desc="When a task is assigned to you" checked={prefs.taskAssigned} onChange={(v) => updatePref('taskAssigned', v)} />
          <Toggle label="Mentions" desc="When someone mentions you in a comment" checked={prefs.mentions} onChange={(v) => updatePref('mentions', v)} />
          <Toggle label="Due date reminders" desc="Before your tasks are due" checked={prefs.dueReminders} onChange={(v) => updatePref('dueReminders', v)} />
          <Toggle label="Weekly digest" desc="A weekly summary of workspace activity" checked={prefs.weeklyDigest} onChange={(v) => updatePref('weeklyDigest', v)} />
        </CardContent></Card></TabsContent>
      </Tabs>
    </div>
  );
}
