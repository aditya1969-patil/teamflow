import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
  task: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true },
  message: { type: String, required: true },
  // 'project' = visible per project-membership rules; 'audit' = destructive
  // actions visible only to the actor and Owner/Admin. Legacy docs without
  // the field are treated as 'project' at query time (see miscService).
  visibility: { type: String, enum: ['project', 'audit'], default: 'project' },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
schema.index({ workspace: 1, createdAt: -1 });
schema.index({ workspace: 1, project: 1, createdAt: -1 });
export const Activity = mongoose.model('Activity', schema);
