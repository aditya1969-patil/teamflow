import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  task: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true },
  mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });
schema.index({ workspace: 1, task: 1, createdAt: 1 });
export const Comment = mongoose.model('Comment', schema);
