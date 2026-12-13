import mongoose, { Schema } from 'mongoose';
import { NOTIFICATION_TYPES } from '@teamflow/shared';
const schema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', default: null },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  title: { type: String, required: true },
  body: { type: String, default: '' },
  link: { type: String, default: null },
  read: { type: Boolean, default: false },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
schema.index({ user: 1, read: 1, createdAt: -1 });
export const Notification = mongoose.model('Notification', schema);
