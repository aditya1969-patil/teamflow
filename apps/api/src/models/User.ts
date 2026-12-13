import mongoose, { Schema, type InferSchemaType } from 'mongoose';
const schema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  avatarUrl: { type: String, default: null },
  emailVerified: { type: Boolean, default: false },
  // v2 OTP registration: true only while a registration awaits OTP
  // verification. Legacy users (created before OTP, emailVerified=false
  // because the old register never required verification to log in) have
  // this unset/false and must NOT be locked out — login/cleanup gate on
  // registrationPending, never on emailVerified alone.
  registrationPending: { type: Boolean, default: false },
  pendingWorkspaceName: { type: String, default: null },
  otpHash: { type: String, default: null, select: false },
  otpExpiresAt: { type: Date, default: null, select: false },
  otpAttempts: { type: Number, default: 0, select: false },
  otpLastSentAt: { type: Date, default: null, select: false },
  verifyTokenHash: { type: String, default: null, select: false },
  verifyTokenExpires: { type: Date, default: null, select: false },
  resetTokenHash: { type: String, default: null, select: false },
  resetTokenExpires: { type: Date, default: null, select: false },
}, { timestamps: true });
export type UserDoc = InferSchemaType<typeof schema> & { _id: mongoose.Types.ObjectId };
export const User = mongoose.model('User', schema);
