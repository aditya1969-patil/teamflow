import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { Project } from '../models/Project.js';
import { Payment } from '../models/Payment.js';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { apiError, badRequest, notFound, planLimit } from '../utils/errors.js';
import { getPaymentGateway, isBillingConfigured, getRazorpayKeyId } from '../drivers/payment.js';
import { paymentDTO } from './mappers.js';
import { PLAN_CONFIG, SOCKET_EVENTS, BILLABLE_ROLES, isBillableRole, type Plan, type Role, type VerifyPaymentInput } from '@teamflow/shared';
import { emitToWorkspace } from '../sockets/index.js';

const PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
type WorkspaceDoc = InstanceType<typeof Workspace>;

function planOf(ws: { plan?: unknown }): Plan {
  return ws.plan === 'pro' || ws.plan === 'enterprise' ? ws.plan : 'starter';
}

/*
 * Lazy downgrade: Pro stays active until currentPeriodEnd, then drops to
 * Starter on the next billing read or limit check — whether the owner
 * cancelled or simply never renewed (no cron needed for correctness; the
 * stored fields are reconciled when observed). Existing data is untouched;
 * only NEW creations/invites become subject to Starter limits. Renewing
 * after expiry starts a fresh period from the payment date (markPaid...).
 */
export async function applyLazyDowngrade(ws: WorkspaceDoc): Promise<WorkspaceDoc> {
  if (planOf(ws) === 'pro'
    && ws.currentPeriodEnd && new Date(ws.currentPeriodEnd).getTime() <= Date.now()) {
    ws.plan = 'starter';
    ws.planStatus = 'active';
    ws.currentPeriodEnd = null;
    await ws.save();
    emitBillingUpdated(ws);
  }
  return ws;
}

function emitBillingUpdated(ws: WorkspaceDoc) {
  emitToWorkspace(String(ws._id), SOCKET_EVENTS.BILLING_UPDATED, {
    workspaceId: String(ws._id), plan: planOf(ws),
    planStatus: (ws.planStatus as string) ?? 'active',
    currentPeriodEnd: ws.currentPeriodEnd ? new Date(ws.currentPeriodEnd).toISOString() : null,
  });
}

async function loadWorkspace(workspaceId: string): Promise<WorkspaceDoc> {
  const ws = await Workspace.findById(workspaceId);
  if (!ws) throw notFound('Workspace not found');
  return applyLazyDowngrade(ws);
}

/** Starter cap: 3 projects. Only NEW creation is blocked; over-limit legacy data keeps working. */
export async function assertProjectLimit(workspaceId: string): Promise<void> {
  const ws = await loadWorkspace(workspaceId);
  const limit = PLAN_CONFIG[planOf(ws)].projects;
  if (limit === null) return;
  const count = await Project.countDocuments({ workspace: workspaceId });
  if (count >= limit) {
    throw planLimit(`Starter plan allows up to ${limit} projects. Upgrade to Pro for unlimited projects.`);
  }
}

export async function billableMemberCount(workspaceId: string): Promise<number> {
  return WorkspaceMember.countDocuments({ workspace: workspaceId, role: { $in: [...BILLABLE_ROLES] } });
}

/** Effective paid seats; legacy Pro workspaces (seats null) grandfather to current billable count. */
export async function effectiveSeats(ws: WorkspaceDoc): Promise<number> {
  if (typeof ws.seats === 'number' && ws.seats > 0) return ws.seats;
  const count = Math.max(1, await billableMemberCount(String(ws._id)));
  if (planOf(ws) === 'pro') { ws.seats = count; await ws.save(); }
  return count;
}

/*
 * Seat model: Pro charges per SEAT (billable role: owner/admin/member);
 * Viewers on Pro are free and never seat-counted. On Starter the cap is
 * TOTAL people (members + viewers) — free tier counts everyone, paid tier
 * makes viewers free (otherwise a free workspace could add unlimited
 * viewers). Adding a billable member beyond paid seats is blocked until
 * the owner buys another seat; removing a member frees their seat.
 */
export async function assertMemberLimit(workspaceId: string, role: Role = 'member'): Promise<void> {
  const ws = await loadWorkspace(workspaceId);
  const plan = planOf(ws);
  if (plan === 'enterprise') return;
  if (plan === 'pro') {
    if (!isBillableRole(role)) return; // Pro viewers: free, unlimited
    const seats = await effectiveSeats(ws);
    const count = await billableMemberCount(workspaceId);
    if (count >= seats) {
      throw planLimit(`All ${seats} paid seat${seats === 1 ? ' is' : 's are'} in use. Add a seat from the Billing page to invite another member, or invite them as a free Viewer.`);
    }
    return;
  }
  const limit = PLAN_CONFIG.starter.members!;
  const totalPeople = await WorkspaceMember.countDocuments({ workspace: workspaceId });
  if (totalPeople >= limit) {
    throw planLimit(`Starter plan allows up to ${limit} people in total (members and viewers). Upgrade to Pro for more seats and free unlimited viewers.`);
  }
}

/*
 * Anti-abuse: plan limits are per workspace, so unlimited free workspaces
 * would bypass them (each Starter workspace grants 3 projects / 5 members).
 * A user may OWN at most two Starter workspaces; owning an active Pro/
 * Enterprise workspace lifts the cap (new workspaces still start on Starter
 * and are billed separately). Membership in other people's workspaces is
 * unaffected. Existing multi-Starter owners are grandfathered — only NEW
 * creation is blocked, existing workspaces keep working.
 */
export async function assertCanCreateWorkspace(userId: string): Promise<void> {
  const owned = await Workspace.find({ owner: userId });
  let starterCount = 0;
  for (const ws of owned) {
    await applyLazyDowngrade(ws);
    if (planOf(ws) !== 'starter') return; // active paid workspace: unlimited creation
    starterCount++;
  }
  if (starterCount >= 2) {
    throw planLimit('Free plan includes up to 2 workspaces. Upgrade one of your workspaces to Pro to create more workspaces.');
  }
}

export async function getBilling(workspaceId: string) {
  const ws = await loadWorkspace(workspaceId);
  const plan = planOf(ws);
  const [projects, members, viewers, payments] = await Promise.all([
    Project.countDocuments({ workspace: workspaceId }),
    billableMemberCount(workspaceId),
    WorkspaceMember.countDocuments({ workspace: workspaceId, role: 'viewer' }),
    Payment.find({ workspace: workspaceId }).sort({ createdAt: -1 }).limit(20),
  ]);
  return {
    workspaceId,
    plan,
    planStatus: (ws.planStatus as string) ?? 'active',
    currentPeriodEnd: ws.currentPeriodEnd ? new Date(ws.currentPeriodEnd).toISOString() : null,
    usage: { projects, members, viewers },
    seats: plan === 'pro' ? await effectiveSeats(ws) : null,
    seatsUsed: members,
    limits: { projects: PLAN_CONFIG[plan].projects, members: PLAN_CONFIG[plan].members },
    payments: payments.map((pay) => paymentDTO(pay as never)),
    razorpayConfigured: isBillingConfigured(),
    keyId: isBillingConfigured() ? getRazorpayKeyId() : null,
    priceInrPaise: PLAN_CONFIG.pro.priceInrPaise,
    priceUsd: PLAN_CONFIG.pro.priceUsd,
    memberCountForPricing: members,
  };
}

function requireGateway() {
  const gateway = getPaymentGateway();
  if (!gateway || !isBillingConfigured()) {
    throw apiError(503, 'BILLING_NOT_CONFIGURED', 'Billing is not configured on this server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to enable upgrades.');
  }
  return gateway;
}

export async function createCheckout(workspaceId: string) {
  const gateway = requireGateway();
  const ws = await loadWorkspace(workspaceId);
  // Renewal charges for paid seats; first upgrade for current billable members.
  const memberCount = planOf(ws) === 'pro'
    ? Math.max(await effectiveSeats(ws), await billableMemberCount(workspaceId))
    : Math.max(1, await billableMemberCount(workspaceId));
  // Pro is priced per seat: ₹649/seat/month (viewers free).
  const amount = PLAN_CONFIG.pro.priceInrPaise * memberCount;
  const receipt = `tf_${workspaceId.slice(-8)}_${Date.now().toString(36)}`;
  let order;
  try {
    order = await gateway.createOrder(amount, 'INR', receipt);
  } catch {
    throw apiError(502, 'BILLING_GATEWAY_ERROR', 'Could not create a payment order. Please try again.');
  }
  await Payment.create({
    workspace: workspaceId, razorpayOrderId: order.id, amount: order.amount,
    currency: order.currency, status: 'created', plan: 'pro', memberCount, kind: 'upgrade', seats: memberCount,
  });
  emitBillingUpdated(await loadWorkspace(workspaceId));
  return { orderId: order.id, amount: order.amount, currency: order.currency, keyId: gateway.keyId };
}

/** Mark a payment paid and upgrade its workspace. Idempotent: an already-paid payment never extends the period twice. */
async function markPaidAndUpgrade(payment: InstanceType<typeof Payment>, razorpayPaymentId: string | null): Promise<boolean> {
  if (payment.status === 'paid') return false;
  payment.status = 'paid';
  if (razorpayPaymentId) payment.razorpayPaymentId = razorpayPaymentId;
  payment.paidAt = new Date();
  await payment.save();
  const ws = await Workspace.findById(payment.workspace);
  if (ws && payment.kind === 'seats') {
    // Prorated seat purchase: seats increase, period unchanged.
    ws.seats = (await effectiveSeats(ws)) + (payment.seats ?? 0);
    await ws.save();
    emitBillingUpdated(ws);
  } else if (ws) {
    const now = Date.now();
    // Renewing early extends from the current period end instead of losing days.
    const base = ws.currentPeriodEnd && new Date(ws.currentPeriodEnd).getTime() > now
      ? new Date(ws.currentPeriodEnd).getTime() : now;
    ws.plan = 'pro';
    ws.planStatus = 'active';
    ws.seats = Math.max(payment.seats ?? payment.memberCount ?? 1, await billableMemberCount(String(ws._id)));
    ws.currentPeriodEnd = new Date(base + PERIOD_MS);
    await ws.save();
    emitBillingUpdated(ws);
  }
  return true;
}

/** Buy extra seats mid-period, prorated by remaining days (min ₹1). */
export async function createAddSeatsCheckout(workspaceId: string, count: number) {
  const gateway = requireGateway();
  const ws = await loadWorkspace(workspaceId);
  if (planOf(ws) !== 'pro') throw badRequest('Add seats is only available on the Pro plan. Upgrade first.');
  const remainingMs = ws.currentPeriodEnd ? new Date(ws.currentPeriodEnd).getTime() - Date.now() : PERIOD_MS;
  const fraction = Math.min(1, Math.max(0, remainingMs / PERIOD_MS));
  const amount = Math.max(100, Math.round(PLAN_CONFIG.pro.priceInrPaise * count * fraction));
  const receipt = `tf_seat_${workspaceId.slice(-8)}_${Date.now().toString(36)}`;
  let order;
  try { order = await gateway.createOrder(amount, 'INR', receipt); }
  catch { throw apiError(502, 'BILLING_GATEWAY_ERROR', 'Could not create a payment order. Please try again.'); }
  await Payment.create({
    workspace: workspaceId, razorpayOrderId: order.id, amount: order.amount,
    currency: order.currency, status: 'created', plan: 'pro', kind: 'seats', seats: count,
  });
  return { orderId: order.id, amount: order.amount, currency: order.currency, keyId: gateway.keyId };
}

export async function verifyCheckout(workspaceId: string, input: VerifyPaymentInput) {
  const gateway = requireGateway();
  const valid = gateway.verifyPaymentSignature(input.razorpay_order_id, input.razorpay_payment_id, input.razorpay_signature);
  if (!valid) throw apiError(400, 'INVALID_SIGNATURE', 'Payment signature verification failed');
  const payment = await Payment.findOne({ razorpayOrderId: input.razorpay_order_id, workspace: workspaceId });
  if (!payment) throw notFound('Payment order not found for this workspace');
  await markPaidAndUpgrade(payment, input.razorpay_payment_id);
  return getBilling(workspaceId);
}

export async function cancelBilling(workspaceId: string) {
  const ws = await loadWorkspace(workspaceId);
  const periodEnd = ws.currentPeriodEnd ? new Date(ws.currentPeriodEnd).getTime() : 0;
  if (planOf(ws) !== 'starter' && periodEnd > Date.now()) {
    // Paid-up period is honoured; lazy downgrade applies after it ends.
    ws.planStatus = 'cancel_at_period_end';
  } else {
    ws.plan = 'starter';
    ws.planStatus = 'active';
    ws.currentPeriodEnd = null;
  }
  await ws.save();
  emitBillingUpdated(ws);
  return getBilling(workspaceId);
}

interface RazorpayWebhookPayload {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string } };
    order?: { entity?: { id?: string } };
  };
}

/*
 * Razorpay webhook: signature over the RAW body, idempotent via WebhookEvent
 * (claimed before processing; claim released if processing throws so a
 * Razorpay retry can succeed). Duplicate deliveries are 200 no-ops.
 */
export async function handleWebhook(rawBody: Buffer, signature: string | undefined, eventIdHeader: string | undefined) {
  const gateway = getPaymentGateway();
  if (!gateway) {
    throw apiError(503, 'BILLING_NOT_CONFIGURED', 'Billing webhooks are not configured on this server.');
  }
  if (!signature || !gateway.verifyWebhookSignature(rawBody, signature)) {
    throw apiError(400, 'INVALID_SIGNATURE', 'Webhook signature verification failed');
  }
  let payload: RazorpayWebhookPayload;
  try {
    payload = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
  } catch {
    throw badRequest('Invalid webhook payload');
  }
  const type = payload.event ?? 'unknown';
  const paymentEntity = payload.payload?.payment?.entity;
  const orderEntity = payload.payload?.order?.entity;
  const entityId = paymentEntity?.id ?? orderEntity?.id ?? 'none';
  const eventId = eventIdHeader || `${type}:${payload.created_at ?? ''}:${entityId}`;

  let claim;
  try {
    claim = await WebhookEvent.create({ eventId, type, processedAt: null });
  } catch (err) {
    if (err && typeof err === 'object' && (err as { code?: number }).code === 11000) {
      return { received: true, duplicate: true };
    }
    throw err;
  }
  try {
    const orderId = paymentEntity?.order_id ?? orderEntity?.id;
    if ((type === 'payment.captured' || type === 'order.paid') && orderId) {
      const payment = await Payment.findOne({ razorpayOrderId: orderId });
      if (payment) await markPaidAndUpgrade(payment, paymentEntity?.id ?? null);
    } else if (type === 'payment.failed' && orderId) {
      const payment = await Payment.findOne({ razorpayOrderId: orderId });
      if (payment && payment.status !== 'paid') {
        payment.status = 'failed';
        if (paymentEntity?.id) payment.razorpayPaymentId = paymentEntity.id;
        await payment.save();
        const ws = await Workspace.findById(payment.workspace);
        if (ws) emitBillingUpdated(ws);
      }
    }
    claim.processedAt = new Date();
    await claim.save();
    return { received: true, duplicate: false };
  } catch (err) {
    await WebhookEvent.deleteOne({ _id: claim._id }).catch(() => undefined);
    throw err;
  }
}
