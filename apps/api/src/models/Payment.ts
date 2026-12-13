import mongoose, { Schema } from 'mongoose';
import { PLANS } from '@teamflow/shared';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  razorpayOrderId: { type: String, required: true, unique: true, index: true },
  razorpayPaymentId: { type: String, default: null },
  // Amount in the smallest currency unit (paise for INR), as Razorpay uses.
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: ['created', 'paid', 'failed', 'refunded'], default: 'created' },
  plan: { type: String, enum: PLANS, default: 'pro' },
  memberCount: { type: Number, default: null },
  // 'upgrade' = full Pro period for memberCount seats; 'seats' = prorated add-seats.
  kind: { type: String, enum: ['upgrade', 'seats'], default: 'upgrade' },
  seats: { type: Number, default: null },
  paidAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ workspace: 1, createdAt: -1 });
export const Payment = mongoose.model('Payment', schema);
