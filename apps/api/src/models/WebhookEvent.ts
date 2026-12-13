import mongoose, { Schema } from 'mongoose';
// Idempotency ledger for Razorpay webhooks: one row per delivered event id,
// claimed before processing so duplicate deliveries are no-ops.
const schema = new Schema({
  eventId: { type: String, required: true, unique: true, index: true },
  type: { type: String, required: true },
  processedAt: { type: Date, default: null },
}, { timestamps: true });
export const WebhookEvent = mongoose.model('WebhookEvent', schema);
