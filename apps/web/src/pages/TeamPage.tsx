import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Mail, Trash2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { UserAvatar } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useGetMembersQuery, useGetInvitesQuery, useCreateInviteMutation, useDeleteInviteMutation, useUpdateMemberRoleMutation, useRemoveMemberMutation } from '@/store/api';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppSelector } from '@/store';
import { apiErrorMessage, cn, toastApiError } from '@/lib/utils';
import { useConfirm } from '@/components/ConfirmProvider';
import type { Role } from '@/lib/types';

const roleBadge: Record<Role, 'default' | 'secondary' | 'outline'> = { owner: 'default', admin: 'secondary', member: 'outline', viewer: 'outline' };
export function TeamPage() {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { activeId, myRole } = useActiveWorkspace();
  const user = useAppSelector((s) => s.auth.user);
  const online = useAppSelector((s) => s.ui.onlineUserIds);
  const isAdmin = myRole === 'owner' || myRole === 'admin';
  const { data: members, isLoading } = useGetMembersQuery(activeId ?? '', { skip: !activeId });
  const { data: invites } = useGetInvitesQuery(activeId ?? '', { skip: !activeId || !isAdmin });
  const [createInvite, { isLoading: inviting }] = useCreateInviteMutation();
  const [deleteInvite] = useDeleteInviteMutation(); const [updateRole] = useUpdateMemberRoleMutation(); const [removeMember] = useRemoveMemberMutation();
  const [inviteOpen, setInviteOpen] = useState(false); const [email, setEmail] = useState(''); const [role, setRole] = useState('member');
  const handleInvite = async () => { try { await createInvite({ workspaceId: activeId ?? '', email, role }).unwrap(); toast.success('Invite sent'); setInviteOpen(false); setEmail(''); } catch (e) { toastApiError(e, navigate); } };
  const handleRole = async (memberId: string, newRole: string) => { try { await updateRole({ workspaceId: activeId ?? '', memberId, role: newRole }).unwrap(); toast.success('Role updated'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  const handleRemove = async (memberId: string, name: string) => {
    const ok = await confirm({ title: `Remove ${name}?`, description: `${name} will lose access to this workspace and its projects. Their past comments and activity remain.`, confirmLabel: 'Remove member', destructive: true });
    if (!ok) return;
    try { await removeMember({ workspaceId: activeId ?? '', memberId }).unwrap(); toast.success('Member removed'); } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Team</h1><p className="text-sm text-muted-foreground">Members of this workspace.</p></div>{isAdmin && <Button onClick={() => setInviteOpen(true)}><UserPlus className="h-4 w-4" /> Invite member</Button>}</div>
      {isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="px-4 py-3 font-medium">Member</th><th className="px-4 py-3 font-medium">Email</th><th className="px-4 py-3 font-medium">Role</th><th className="px-4 py-3 font-medium">Presence</th>{isAdmin && <th className="px-4 py-3 font-medium">Actions</th>}</tr></thead>
            <tbody>
              {members?.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="max-w-[220px] px-4 py-3"><span className="flex min-w-0 items-center gap-2.5"><UserAvatar name={m.user.name} avatarUrl={m.user.avatarUrl} className="shrink-0" /><span className="truncate font-medium" title={m.user.name}>{m.user.name}{m.user.id === user?.id ? ' (you)' : ''}</span></span></td>
                  <td className="max-w-[200px] px-4 py-3 text-muted-foreground"><span className="block truncate" title={m.user.email}>{m.user.email}</span></td>
                  <td className="px-4 py-3"><Badge variant={roleBadge[m.role]} className="capitalize">{m.role}</Badge></td>
                  <td className="px-4 py-3"><span className={cn('inline-flex items-center gap-1.5 text-xs', online.includes(m.user.id) ? 'text-emerald-600' : 'text-muted-foreground')}><span className={cn('h-2 w-2 rounded-full', online.includes(m.user.id) ? 'bg-emerald-500' : 'bg-slate-300')} />{online.includes(m.user.id) ? 'Online' : 'Offline'}</span></td>
                  {isAdmin && <td className="px-4 py-3">{m.role !== 'owner' && m.user.id !== user?.id ? <span className="flex items-center gap-2"><Select value={m.role} onChange={(e) => handleRole(m.id, e.target.value)} className="h-8 w-28" aria-label={`Role for ${m.user.name}`}><option value="member">Member</option><option value="admin">Admin</option><option value="viewer">Viewer</option></Select><Button variant="ghost" size="icon" aria-label={`Remove ${m.user.name}`} onClick={() => handleRemove(m.id, m.user.name)}><Trash2 className="h-4 w-4 text-destructive" /></Button></span> : <span className="text-xs text-muted-foreground">—</span>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {(!members || members.length === 0) && <p className="p-6 text-center text-sm text-muted-foreground">No members yet.</p>}
        </div>
      )}
      {invites && invites.length > 0 && (
        <div className="rounded-lg border bg-card p-5"><h2 className="font-semibold">Pending invites</h2><div className="mt-3 space-y-2">{invites.map((inv) => <div key={inv.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"><Mail className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate" title={inv.email}>{inv.email}</span><Badge variant="secondary" className="shrink-0 capitalize">{inv.role}</Badge>{isAdmin && <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Revoke invite for ${inv.email}`} onClick={() => deleteInvite({ workspaceId: activeId ?? '', inviteId: inv.id }).unwrap().then(() => toast.success('Invite revoked')).catch((e) => toast.error(apiErrorMessage(e)))}><Trash2 className="h-4 w-4 text-destructive" /></Button>}</div>)}</div></div>
      )}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent><DialogHeader><DialogTitle>Invite member</DialogTitle><DialogDescription>They will receive an email invitation to join this workspace.</DialogDescription></DialogHeader>
          <div className="space-y-4"><div className="space-y-2"><Label htmlFor="inv-email">Email</Label><Input id="inv-email" type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="space-y-2"><Label>Role</Label><Select value={role} onChange={(e) => setRole(e.target.value)}><option value="member">Member (paid seat on Pro)</option><option value="admin">Admin (paid seat on Pro)</option><option value="viewer">Viewer — view + comment only (free on Pro)</option></Select><p className="text-xs text-muted-foreground">Viewers can see projects and comment, but cannot create or edit tasks. They never use a paid seat on Pro; on Starter they count toward the 5-people limit.</p></div></div>
          <DialogFooter><Button variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button><Button onClick={handleInvite} disabled={inviting || !email}>Send invite</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
