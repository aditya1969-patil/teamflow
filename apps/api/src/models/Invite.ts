import mongoose, { Schema } from 'mongoose';
import { ROLES, INVITE_STATUSES } from '@teamflow/shared';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  email: { type: String, required: true, lowercase: true },
  role: { type: String, enum: ROLES, default: 'member' },
  tokenHash: { type: String, required: true, unique: true },
  status: { type: String, enum: INVITE_STATUSES, default: 'pending' },
  invitedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
schema.index({ workspace: 1, email: 1, status: 1 });
export const Invite = mongoose.model('Invite', schema);
