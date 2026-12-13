import mongoose, { Schema } from 'mongoose';
import { PROJECT_STATUSES, PROJECT_VISIBILITIES } from '@teamflow/shared';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  color: { type: String, default: '#6366f1' },
  status: { type: String, enum: PROJECT_STATUSES, default: 'active' },
  // Model C visibility. Legacy docs without the field read as 'public'
  // (queries use $ne: 'private', DTO mapper defaults to 'public').
  visibility: { type: String, enum: PROJECT_VISIBILITIES, default: 'public' },
  dueDate: { type: Date, default: null },
  members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  // When each member joined the project (audit / "joined" markers).
  // `members` stays the membership source of truth; legacy docs without
  // memberJoinedAt fall back to project.createdAt in the DTO mapper.
  memberJoinedAt: [{ user: { type: Schema.Types.ObjectId, ref: 'User' }, joinedAt: { type: Date, default: Date.now } }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
schema.index({ workspace: 1, status: 1, createdAt: -1 });
export const Project = mongoose.model('Project', schema);
