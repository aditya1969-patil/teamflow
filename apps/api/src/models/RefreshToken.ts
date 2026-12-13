import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  replacedBy: { type: Schema.Types.ObjectId, ref: 'RefreshToken', default: null },
  revokedAt: { type: Date, default: null },
  // Set when the short concurrent-refresh grace redemption is used (once).
  graceRedeemedAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RefreshToken = mongoose.model('RefreshToken', schema);
