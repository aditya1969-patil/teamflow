import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';

export interface StoredFile { url: string; storageKey: string; resourceType: string; }
export const useCloudinary = !!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
if (useCloudinary) {
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET });
}
export const uploadsDir = path.resolve(process.cwd(), 'uploads');
// Avatars are low-sensitivity and rendered in <img> tags, so they live in a
// public sub-directory; task attachments are never served statically.
export const avatarsDir = path.join(uploadsDir, 'avatars');

function safeName(originalName: string): string {
  return originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
}
function extensionOf(originalName: string): string {
  const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  return ext.length > 1 && ext.length <= 10 ? ext : '';
}

/**
 * Task-attachment storage.
 * - Cloudinary: uploaded as `type: 'authenticated'` so the raw URL is useless
 *   without a signature; downloads go through the API, which checks workspace
 *   membership and returns a short-lived signed URL. PDFs/docs use
 *   `resource_type: 'raw'` (image-type PDFs are blocked by Cloudinary's
 *   default PDF-delivery ACL — BUG-13).
 * - Local: files land in uploadsDir and are streamed only by the
 *   authenticated download route (BUG-10). The returned `url` is an internal
 *   marker, never exposed to clients (AttachmentDTO.url is the download path).
 */
export async function storeFile(buffer: Buffer, originalName: string, mimeType: string): Promise<StoredFile> {
  const resourceType = mimeType.startsWith('image/') ? 'image' : 'raw';
  if (useCloudinary) {
    // Raw assets need the extension inside the public_id for correct delivery.
    const publicId = `${Date.now()}-${crypto.randomUUID()}${resourceType === 'raw' ? extensionOf(originalName) : ''}`;
    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'teamflow/attachments', public_id: publicId, resource_type: resourceType, type: 'authenticated' },
        (err, res) => {
          if (err || !res) reject(err ?? new Error('Cloudinary upload failed')); else resolve(res as { secure_url: string; public_id: string });
        },
      );
      stream.end(buffer);
    });
    return { url: result.secure_url, storageKey: result.public_id, resourceType };
  }
  await fs.mkdir(uploadsDir, { recursive: true });
  const key = `${Date.now()}-${crypto.randomUUID()}-${safeName(originalName)}`;
  await fs.writeFile(path.join(uploadsDir, key), buffer);
  return { url: `/uploads/${key}`, storageKey: key, resourceType };
}

/** Short-lived signed Cloudinary URL for an authenticated attachment. */
export function signedAttachmentUrl(storageKey: string, resourceType: string): string {
  return cloudinary.url(storageKey, {
    resource_type: resourceType || 'image',
    type: 'authenticated',
    sign_url: true,
    secure: true,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
  });
}

/** Absolute local path for an attachment key; basename() blocks traversal. */
export function localAttachmentPath(storageKey: string): string {
  return path.join(uploadsDir, path.basename(storageKey));
}

export async function deleteFile(storageKey: string, resourceType = 'image'): Promise<void> {
  if (!storageKey) return;
  if (useCloudinary) {
    // New assets are 'authenticated'; legacy ones were public 'upload' assets.
    const res = await cloudinary.uploader.destroy(storageKey, { resource_type: resourceType, type: 'authenticated' }).catch(() => null);
    if (!res || (res as { result?: string }).result !== 'ok') {
      await cloudinary.uploader.destroy(storageKey, { resource_type: resourceType }).catch(() => undefined);
    }
    return;
  }
  await fs.unlink(localAttachmentPath(storageKey)).catch(() => undefined);
}

/** Avatar storage: public by design (rendered in <img> tags everywhere). */
export async function storeAvatarFile(buffer: Buffer, originalName: string): Promise<StoredFile> {
  if (useCloudinary) {
    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'teamflow/avatars', resource_type: 'image', type: 'upload' },
        (err, res) => {
          if (err || !res) reject(err ?? new Error('Cloudinary upload failed')); else resolve(res as { secure_url: string; public_id: string });
        },
      );
      stream.end(buffer);
    });
    return { url: result.secure_url, storageKey: result.public_id, resourceType: 'image' };
  }
  await fs.mkdir(avatarsDir, { recursive: true });
  const key = `${Date.now()}-${crypto.randomUUID()}-${safeName(originalName)}`;
  await fs.writeFile(path.join(avatarsDir, key), buffer);
  return { url: `/uploads/avatars/${key}`, storageKey: key, resourceType: 'image' };
}

/** Best-effort removal of a previous avatar given its stored public URL. */
export async function deleteAvatarByUrl(avatarUrl: string | null | undefined): Promise<void> {
  if (!avatarUrl) return;
  if (avatarUrl.startsWith('/uploads/avatars/')) {
    await fs.unlink(path.join(avatarsDir, path.basename(avatarUrl))).catch(() => undefined);
    return;
  }
  if (useCloudinary && avatarUrl.includes('res.cloudinary.com')) {
    // https://res.cloudinary.com/<cloud>/image/upload/v<version>/<public_id>.<ext>
    const match = avatarUrl.match(/\/image\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z0-9]+$/);
    if (match?.[1]) await cloudinary.uploader.destroy(match[1], { resource_type: 'image' }).catch(() => undefined);
  }
}
