import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Bell, CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetNotificationsQuery, useMarkNotificationReadMutation, useMarkAllNotificationsReadMutation, useAcceptInviteNotificationMutation, useDeclineInviteNotificationMutation } from '@/store/api';
import { useDispatch } from 'react-redux';
import { setActiveWorkspace } from '@/store/workspaceSlice';
import { apiErrorMessage, cn, notificationTarget } from '@/lib/utils';
import type { NotificationDTO } from '@/lib/types';

export function NotificationsPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [acceptInvite, { isLoading: accepting }] = useAcceptInviteNotificationMutation();
  const [declineInvite, { isLoading: declining }] = useDeclineInviteNotificationMutation();
  const { data, isLoading } = useGetNotificationsQuery();
  const [markRead] = useMarkNotificationReadMutation(); const [markAll, { isLoading: markingAll }] = useMarkAllNotificationsReadMutation();
  const unread = data?.items.filter((n) => !n.read).length ?? 0;
  const handleAll = async () => { try { await markAll().unwrap(); toast.success('All notifications marked read'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  // Dual-channel invite: Accept/Decline act on the same invite record as
  // the email link; whichever channel is used first wins.
  const inviteIdOf = (n: NotificationDTO) => (n.type === 'invite' && n.metadata?.inviteStatus === 'pending' ? String(n.metadata.inviteId ?? '') : '');
  const handleAccept = async (n: NotificationDTO) => {
    try {
      const ws = await acceptInvite(inviteIdOf(n)).unwrap();
      dispatch(setActiveWorkspace(ws.id));
      toast.success(`You joined ${ws.name}`);
      navigate('/app/dashboard');
    } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  const handleDecline = async (n: NotificationDTO) => {
    try { await declineInvite(inviteIdOf(n)).unwrap(); toast.success('Invitation declined'); }
    catch (e) { toast.error(apiErrorMessage(e)); }
  };
  // BUG-2: mark read AND navigate to the exact task (Slack-style deep link).
  const handleClick = (n: NotificationDTO) => {
    if (!n.read) markRead(n.id).unwrap().catch((e) => toast.error(apiErrorMessage(e)));
    const target = notificationTarget(n);
    if (target) navigate(target);
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Notifications</h1><p className="text-sm text-muted-foreground">{unread} unread</p></div><Button variant="outline" onClick={handleAll} disabled={markingAll || unread === 0}><CheckCheck className="h-4 w-4" /> Mark all read</Button></div>
      {isLoading ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
        : !data || data.items.length === 0 ? <div className="rounded-lg border border-dashed p-10 text-center"><Bell className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-3 font-medium">All caught up</p><p className="text-sm text-muted-foreground">New notifications will appear here.</p></div>
          : <div className="space-y-2">{data.items.map((n) => (
            <div key={n.id} className={cn('flex w-full items-start gap-3 rounded-lg border bg-card px-4 py-3 hover:bg-accent', !n.read && 'border-primary/40 bg-primary/5')}>
              {/* Real button for the row (keyboard/screen-reader accessible);
                  Accept/Decline are sibling buttons — no nested interactives. */}
              <button type="button" onClick={() => handleClick(n)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-primary')} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{n.title ? <><span className="font-semibold">{n.title}</span> — </> : null}{n.body ?? n.message}</span>
                  <span className="block text-xs text-muted-foreground">{format(new Date(n.createdAt), 'MMM d, yyyy · h:mm a')}</span>
                  {!inviteIdOf(n) && n.type === 'invite' && n.metadata?.inviteStatus ? (
                    <span className="mt-1 block text-xs capitalize text-muted-foreground">{String(n.metadata.inviteStatus)}</span>
                  ) : null}
                </span>
              </button>
              {inviteIdOf(n) ? (
                <span className="flex shrink-0 gap-2">
                  <Button size="sm" disabled={accepting || declining} onClick={() => void handleAccept(n)}>Accept</Button>
                  <Button size="sm" variant="outline" disabled={accepting || declining} onClick={() => void handleDecline(n)}>Decline</Button>
                </span>
              ) : null}
            </div>
          ))}</div>}
    </div>
  );
}
