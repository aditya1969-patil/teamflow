import mongoose, { Schema } from 'mongoose';
import { ROLES } from '@teamflow/shared';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ROLES, required: true, default: 'member' },
}, { timestamps: true });
schema.index({ workspace: 1, user: 1 }, { unique: true });
schema.index({ user: 1, workspace: 1 });
export const WorkspaceMember = mongoose.model('WorkspaceMember', schema);
