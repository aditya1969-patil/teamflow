import { useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Check, CreditCard, FolderKanban, Loader2, Mail, ShieldAlert, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ConfirmProvider';
import { useActiveWorkspace } from '@/hooks/useWorkspace';
import { useAppSelector } from '@/store';
import {
  useGetBillingQuery,
  useCreateBillingCheckoutMutation,
  useVerifyBillingPaymentMutation,
  useCancelBillingMutation,
  useAddBillingSeatsMutation,
} from '@/store/api';
import { apiErrorCode, apiErrorMessage, cn } from '@/lib/utils';
import type { PlanId } from '@/lib/types';

/* Razorpay Checkout.js is loaded on demand, only when upgrading. */
interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description?: string;
  prefill?: { name?: string; email?: string };
  theme?: { color?: string };
  handler: (response: RazorpaySuccessResponse) => void;
  modal?: { ondismiss?: () => void };
}
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

let razorpayScriptPromise: Promise<void> | null = null;
function loadRazorpayCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  razorpayScriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { razorpayScriptPromise = null; reject(new Error('Could not load the payment checkout. Check your connection and try again.')); };
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
}

const PLAN_LABELS: Record<PlanId, string> = { starter: 'Starter', pro: 'Pro', enterprise: 'Enterprise' };

function formatInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees.toLocaleString('en-IN') : rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPaymentAmount(amount: number, currency: string): string {
  // Razorpay amounts are in the smallest currency unit (paise for INR).
  if (currency.toUpperCase() === 'INR') return formatInr(amount);
  return `${currency.toUpperCase()} ${(amount / 100).toFixed(2)}`;
}

function UsageBar({ label, icon: Icon, used, limit }: { label: string; icon: typeof FolderKanban; used: number; limit: number | null }) {
  const pct = limit === null || limit === 0 ? (limit === null ? Math.min(100, used > 0 ? 12 : 0) : 100) : Math.min(100, Math.round((used / limit) * 100));
  const atLimit = limit !== null && used >= limit;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium"><Icon className="h-4 w-4 text-muted-foreground" /> {label}</span>
        <span className={cn('text-muted-foreground', atLimit && 'font-semibold text-destructive')}>
          {used} / {limit === null ? 'Unlimited' : limit}
        </span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-muted" role="progressbar" aria-label={`${label} usage`} aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit ?? undefined}>
        <div className={cn('h-2 rounded-full transition-all', atLimit ? 'bg-destructive' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      {atLimit && <p className="mt-1 text-xs text-destructive">You have reached the {label.toLowerCase()} limit on your current plan.</p>}
    </div>
  );
}

export function BillingPage() {
  const confirm = useConfirm();
  const user = useAppSelector((s) => s.auth.user);
  const { activeId, active, myRole, workspaces, isLoading: workspacesLoading } = useActiveWorkspace();
  const isOwner = myRole === 'owner';
  const { data: billing, isLoading, isError, refetch } = useGetBillingQuery(activeId ?? '', { skip: !activeId });
  const [createCheckout] = useCreateBillingCheckoutMutation();
  const [verifyPayment] = useVerifyBillingPaymentMutation();
  const [cancelBilling, { isLoading: cancelling }] = useCancelBillingMutation();
  const [addSeats] = useAddBillingSeatsMutation();
  const [seatCount, setSeatCount] = useState(1);
  const [upgrading, setUpgrading] = useState(false);

  if (!workspacesLoading && workspaces.length === 0) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-dashed p-10 text-center">
        <CreditCard className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-3 text-xl font-bold">No workspace yet</h1>
        <p className="mt-1 text-sm text-muted-foreground">Create a workspace before managing billing.</p>
        <Button className="mt-4" asChild><Link to="/onboarding/create-workspace">Create workspace</Link></Button>
      </div>
    );
  }
  if (workspacesLoading || isLoading || !activeId) {
    return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-40" /><div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div></div>;
  }
  if (isError || !billing) {
    return (
      <div className="rounded-lg border p-6 text-center">
        <p className="text-sm text-muted-foreground">Could not load billing for this workspace.</p>
        <Button className="mt-3" onClick={() => refetch()}>Retry</Button>
      </div>
    );
  }

  const proPrice = formatInr(billing.priceInrPaise || 64900);
  const periodEnd = billing.currentPeriodEnd ? format(new Date(billing.currentPeriodEnd), 'MMM d, yyyy') : null;
  const cancelScheduled = /cancel/i.test(billing.planStatus) && billing.plan !== 'starter';
  const checkoutDisabled = !billing.razorpayConfigured || !isOwner || upgrading;

  const openCheckout = async (makeOrder: () => Promise<{ orderId: string; amount: number; currency: string; keyId: string }>, successTitle: string) => {
    if (!isOwner || upgrading) return;
    setUpgrading(true);
    try {
      const order = await makeOrder();
      await loadRazorpayCheckout();
      if (!window.Razorpay) throw new Error('Payment checkout is unavailable right now. Please try again.');
      const checkout = new window.Razorpay({
        key: order.keyId || billing.keyId || '',
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: 'TeamFlow',
        description: `TeamFlow Pro — ${active?.name ?? 'workspace'}`,
        prefill: { name: user?.name, email: user?.email },
        theme: { color: '#6366f1' },
        modal: { ondismiss: () => setUpgrading(false) },
        handler: (response) => {
          void (async () => {
            try {
              await verifyPayment({ workspaceId: activeId, ...response }).unwrap();
              toast.success(successTitle);
              await refetch();
            } catch (e) {
              toast.error(apiErrorMessage(e, 'Payment received but verification failed. Contact support with your payment id.'));
            } finally {
              setUpgrading(false);
            }
          })();
        },
      });
      checkout.open();
    } catch (e) {
      setUpgrading(false);
      if (apiErrorCode(e) === 'BILLING_NOT_CONFIGURED') {
        toast.error('Online payments are not set up yet for this workspace.');
      } else {
        toast.error(apiErrorMessage(e, 'Could not start checkout. Please try again.'));
      }
    }
  };

  const handleUpgrade = () => openCheckout(() => createCheckout({ workspaceId: activeId, plan: 'pro' }).unwrap(), 'Welcome to Pro');
  const handleAddSeats = () => openCheckout(() => addSeats({ workspaceId: activeId, count: seatCount }).unwrap(), 'Seats added');

  const handleCancel = async () => {
    const ok = await confirm({
      title: 'Cancel Pro plan?',
      description: periodEnd
        ? `Your workspace stays on Pro until ${periodEnd}, then moves to the Starter plan (3 projects, up to 5 members). Existing data is kept, but creating beyond Starter limits will be blocked.`
        : 'Your workspace will move to the Starter plan at the end of the current billing period (3 projects, up to 5 members). Existing data is kept, but creating beyond Starter limits will be blocked.',
      confirmLabel: 'Cancel plan',
      cancelLabel: 'Keep Pro',
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancelBilling(activeId).unwrap();
      toast.success('Plan cancellation scheduled', { description: periodEnd ? `Pro stays active until ${periodEnd}.` : 'Pro stays active until the end of the billing period.' });
      await refetch();
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not cancel the plan. Please try again.'));
    }
  };

  const plans: Array<{ id: PlanId; price: string; suffix?: string; features: string[]; hot?: boolean }> = [
    { id: 'starter', price: '₹0', suffix: 'forever', features: ['3 projects', 'Up to 5 people (members + viewers)', 'Kanban boards', 'Comments & mentions'] },
    { id: 'pro', price: proPrice, suffix: '/seat/mo', hot: true, features: ['Unlimited projects', 'Paid seats for editors, viewers free', 'Analytics & calendar', 'File attachments', 'Priority support'] },
    { id: 'enterprise', price: 'Custom', features: ['SSO & audit logs', 'Priority support', 'Custom retention', 'Dedicated onboarding'] },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><CreditCard className="h-6 w-6 text-primary" /> Billing</h1>
        <p className="text-sm text-muted-foreground">Plan and usage for {active?.name ?? 'your workspace'}.</p>
      </div>

      {!isOwner && (
        <p className="rounded-md border bg-accent/50 px-3 py-2 text-sm text-muted-foreground">
          You can view this workspace&apos;s plan and usage. Only the workspace owner can upgrade or cancel the plan.
        </p>
      )}
      {!billing.razorpayConfigured && (
        <div className="flex gap-2.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="note">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p><span className="font-semibold">Online payments are not set up yet.</span> Razorpay keys have not been configured for this deployment, so checkout is disabled. Usage and plan limits below are still accurate.</p>
        </div>
      )}
      {cancelScheduled && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          Cancellation scheduled — this workspace moves to Starter{periodEnd ? ` on ${periodEnd}` : ' at the end of the billing period'}.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Current plan: {PLAN_LABELS[billing.plan]}
              <Badge variant={billing.plan === 'starter' ? 'secondary' : 'default'} className="capitalize">{billing.planStatus.replace(/_/g, ' ')}</Badge>
            </CardTitle>
            <CardDescription>
              {billing.plan === 'starter'
                ? 'Free forever, with limits on projects and members.'
                : periodEnd
                  ? `Current period ends ${periodEnd}.`
                  : 'Your subscription is active.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageBar label="Projects" icon={FolderKanban} used={billing.usage.projects} limit={billing.limits.projects} />
            {billing.plan === 'pro'
              ? <UsageBar label="Paid seats" icon={Users} used={billing.seatsUsed ?? billing.usage.members} limit={billing.seats ?? null} />
              : <UsageBar label="People (members + viewers)" icon={Users} used={billing.usage.members + (billing.usage.viewers ?? 0)} limit={billing.limits.members} />}
            <p className="text-xs text-muted-foreground">
              {billing.usage.viewers ?? 0} viewer{(billing.usage.viewers ?? 0) === 1 ? '' : 's'} — view + comment only. {billing.plan === 'pro' ? 'Free on Pro, never use a seat.' : 'Counted in the Starter 5-people limit; free and unlimited on Pro.'}
            </p>
            {billing.plan === 'pro' && isOwner && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm" htmlFor="seat-count">Add seats</label>
                <input id="seat-count" type="number" min={1} max={100} value={seatCount}
                  onChange={(e) => setSeatCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                  className="h-9 w-20 rounded-md border bg-background px-2 text-sm" />
                <Button onClick={() => { void handleAddSeats(); }} disabled={checkoutDisabled}>
                  {upgrading ? <><Loader2 className="h-4 w-4 animate-spin" /> Opening checkout...</> : 'Buy seats (prorated)'}
                </Button>
                <span className="text-xs text-muted-foreground">Charged only for the days left in this period.</span>
              </div>
            )}
            {billing.plan !== 'starter' && isOwner && !cancelScheduled && (
              <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => { void handleCancel(); }} disabled={cancelling}>
                {cancelling ? <><Loader2 className="h-4 w-4 animate-spin" /> Cancelling...</> : 'Cancel plan'}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payment history</CardTitle>
            <CardDescription>Payments made for this workspace.</CardDescription>
          </CardHeader>
          <CardContent>
            {billing.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet. Upgrade to Pro and your receipts will appear here.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-2 font-medium">Date</th><th className="py-2 pr-2 font-medium">Plan</th><th className="py-2 pr-2 font-medium">Amount</th><th className="py-2 pr-2 font-medium">Status</th><th className="py-2 font-medium">Payment ID</th></tr></thead>
                  <tbody>
                    {billing.payments.map((p) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-2 pr-2 whitespace-nowrap">{format(new Date(p.createdAt), 'MMM d, yyyy')}</td>
                        <td className="py-2 pr-2 capitalize">{p.plan}</td>
                        <td className="py-2 pr-2 whitespace-nowrap font-medium">{formatPaymentAmount(p.amount, p.currency)}</td>
                        <td className="py-2 pr-2"><Badge variant={/paid|captured|success/i.test(p.status) ? 'success' : 'secondary'} className="capitalize">{p.status.replace(/_/g, ' ')}</Badge></td>
                        <td className="max-w-[140px] truncate py-2 text-xs text-muted-foreground" title={p.razorpayPaymentId ?? undefined}>{p.razorpayPaymentId ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div>
        <h2 className="text-lg font-semibold">Compare plans</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {plans.map((plan) => {
            const isCurrent = billing.plan === plan.id;
            return (
              <div key={plan.id} className={cn('flex flex-col rounded-lg border bg-card p-6 shadow-xs', plan.hot && 'ring-2 ring-primary')}>
                {plan.hot && <Badge className="mb-3 self-start">Most popular</Badge>}
                <h3 className="font-semibold">{PLAN_LABELS[plan.id]}</h3>
                <p className="mt-2 text-3xl font-bold">{plan.price}{plan.suffix && <span className="text-sm font-normal text-muted-foreground"> {plan.suffix}</span>}</p>
                <ul className="mt-4 flex-1 space-y-2">
                  {plan.features.map((f) => <li key={f} className="flex gap-2 text-sm"><Check className="h-4 w-4 shrink-0 text-primary" />{f}</li>)}
                </ul>
                <div className="mt-6">
                  {isCurrent ? (
                    <Button className="w-full" variant="secondary" disabled>Current plan</Button>
                  ) : plan.id === 'pro' ? (
                    <Button className="w-full" disabled={checkoutDisabled} onClick={() => { void handleUpgrade(); }}>
                      {upgrading ? <><Loader2 className="h-4 w-4 animate-spin" /> Opening checkout...</> : `Upgrade to Pro — ${proPrice}/user/mo`}
                    </Button>
                  ) : plan.id === 'enterprise' ? (
                    <Button className="w-full" variant="outline" asChild>
                      <a href="mailto:adityapatil9355@gmail.com?subject=TeamFlow%20Enterprise"><Mail className="h-4 w-4" /> Contact sales</a>
                    </Button>
                  ) : (
                    <Button className="w-full" variant="outline" disabled>Included free</Button>
                  )}
                  {plan.id === 'pro' && !isCurrent && !billing.razorpayConfigured && (
                    <p className="mt-2 text-center text-xs text-muted-foreground">Checkout unavailable until payments are configured.</p>
                  )}
                  {plan.id === 'pro' && !isCurrent && billing.razorpayConfigured && !isOwner && (
                    <p className="mt-2 text-center text-xs text-muted-foreground">Ask the workspace owner to upgrade.</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
