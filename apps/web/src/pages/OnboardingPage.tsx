import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowRight, Building2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { AuthShell } from './AuthPages';
import { useCreateWorkspaceMutation, useCreateInviteMutation } from '@/store/api';
import { useAppDispatch } from '@/store';
import { setActiveWorkspace } from '@/store/workspaceSlice';
import { ONBOARDING_SKIP_KEY } from '@/components/ProtectedRoute';
import { toastApiError } from '@/lib/utils';

export function OnboardingPage() {
  const navigate = useNavigate(); const dispatch = useAppDispatch();
  const goToDashboard = () => { sessionStorage.setItem(ONBOARDING_SKIP_KEY, '1'); navigate('/app/dashboard'); };
  const [step, setStep] = useState(1); const [name, setName] = useState(''); const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState(''); const [inviteRole, setInviteRole] = useState('member');
  const [createWs, { isLoading }] = useCreateWorkspaceMutation(); const [createInvite] = useCreateInviteMutation();
  const handleCreate = async () => {
    if (name.trim().length < 2) { toast.error('Give your workspace a name'); return; }
    try { const ws = await createWs({ name: name.trim() }).unwrap(); setWorkspaceId(ws.id); dispatch(setActiveWorkspace(ws.id)); setStep(2); }
    catch (e) { toastApiError(e, navigate); }
  };
  const handleInvite = async () => {
    if (!workspaceId || !inviteEmail.trim()) return;
    try { await createInvite({ workspaceId, email: inviteEmail.trim(), role: inviteRole }).unwrap(); toast.success('Invite sent'); setInviteEmail(''); }
    catch (e) { toastApiError(e, navigate); }
  };
  return (
    <AuthShell title={step === 1 ? 'Create your workspace' : 'Invite your team'} desc={step === 1 ? 'A workspace holds your projects and team.' : 'Teammates get an email invite. You can skip and invite later.'}>
      {step === 1 ? (
        <div className="space-y-4">
          <div className="space-y-2"><Label htmlFor="wsname">Workspace name</Label><Input id="wsname" placeholder="Acme Inc." value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleCreate()} /></div>
          <Button className="w-full" onClick={handleCreate} disabled={isLoading}><Building2 className="h-4 w-4" /> Create workspace</Button>
          <Button variant="outline" className="w-full" onClick={goToDashboard}>Go to dashboard</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2"><Input type="email" placeholder="teammate@company.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} aria-label="Invite email" /><Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="w-32" aria-label="Invite role"><option value="member">Member</option><option value="admin">Admin</option></Select></div>
          <Button variant="outline" className="w-full" onClick={handleInvite}><UserPlus className="h-4 w-4" /> Send invite</Button>
          <div className="flex gap-2"><Button variant="ghost" className="flex-1" onClick={goToDashboard}>Skip for now</Button><Button className="flex-1" onClick={goToDashboard}>Go to dashboard <ArrowRight className="h-4 w-4" /></Button></div>
        </div>
      )}
    </AuthShell>
  );
}
