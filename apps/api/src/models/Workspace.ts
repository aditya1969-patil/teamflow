import mongoose, { Schema } from 'mongoose';
import { PLANS, PLAN_STATUSES } from '@teamflow/shared';
const schema = new Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, index: true },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  // Billing (v2). Defaults are safe for legacy docs: missing fields read as
  // starter/active, so existing workspaces keep working under Starter limits
  // for NEW projects/invites only (existing over-limit data is untouched).
  plan: { type: String, enum: PLANS, default: 'starter' },
  planStatus: { type: String, enum: PLAN_STATUSES, default: 'active' },
  currentPeriodEnd: { type: Date, default: null },
  razorpayCustomerId: { type: String, default: null },
  // Paid seats on Pro (billable roles only; viewers are free). null = legacy
  // Pro workspace: grandfathered to its current billable member count.
  seats: { type: Number, default: null },
}, { timestamps: true });
export const Workspace = mongoose.model('Workspace', schema);
