import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  task: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
  fileName: { type: String, required: true },
  url: { type: String, required: true },
  storageKey: { type: String, default: '' },
  // Cloudinary resource type used at upload ('raw' for PDFs/docs so signed
  // delivery works, 'image' for images). Legacy docs default to 'image'.
  storageResourceType: { type: String, default: 'image' },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true },
  uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
schema.index({ workspace: 1, task: 1, createdAt: -1 });
export const Attachment = mongoose.model('Attachment', schema);
