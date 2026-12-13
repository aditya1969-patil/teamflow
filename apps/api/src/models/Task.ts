import mongoose, { Schema } from 'mongoose';
import { TASK_STATUSES, PRIORITIES } from '@teamflow/shared';
const subtask = new Schema({ title: { type: String, required: true }, done: { type: Boolean, default: false } }, { _id: true });
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  status: { type: String, enum: TASK_STATUSES, default: 'todo' },
  priority: { type: String, enum: PRIORITIES, default: 'medium' },
  // Fractional ordering within a status column — see utils/helpers.computeNewPosition
  position: { type: Number, required: true, default: 1000 },
  labels: [{ type: String }],
  dueDate: { type: Date, default: null },
  assignees: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  subtasks: [subtask],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  completedAt: { type: Date, default: null },
  // Who moved the task into Done (accountability for the Done column).
  // Stamped on transition into 'done', cleared when reopened.
  completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  // Append-only audit of Done transitions (complete/reopen), oldest first.
  // Legacy tasks read as [] via the default.
  completionHistory: [{
    action: { type: String, enum: ['completed', 'reopened'], required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
  }],
}, { timestamps: true });
schema.index({ project: 1, status: 1, position: 1 });
schema.index({ workspace: 1, assignees: 1, dueDate: 1 });
schema.index({ workspace: 1, project: 1, createdAt: -1 });
schema.index({ title: 'text', description: 'text' });
export const Task = mongoose.model('Task', schema);
