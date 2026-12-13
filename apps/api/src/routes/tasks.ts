import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../utils/helpers.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import * as tc from '../controllers/taskController.js';
import { updateTaskSchema, moveTaskSchema, updateSubtaskSchema, createCommentSchema } from '@teamflow/shared';
import { ALLOWED_MIME } from '../services/attachmentService.js';
import { badRequest } from '../utils/errors.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) cb(null, true);
    else cb(badRequest('File type not allowed. Allowed: images, PDF, DOC/DOCX, TXT, ZIP'));
  },
});

export const taskRouter = Router();
taskRouter.use(authenticate);
taskRouter.get('/:taskId', asyncHandler(tc.getTask));
taskRouter.patch('/:taskId', validate(updateTaskSchema), asyncHandler(tc.updateTask));
taskRouter.delete('/:taskId', asyncHandler(tc.deleteTask));
taskRouter.patch('/:taskId/move', validate(moveTaskSchema), asyncHandler(tc.moveTask));
taskRouter.patch('/:taskId/subtasks/:subtaskId', validate(updateSubtaskSchema), asyncHandler(tc.updateSubtask));
taskRouter.get('/:taskId/comments', asyncHandler(tc.listComments));
taskRouter.post('/:taskId/comments', validate(createCommentSchema), asyncHandler(tc.createComment));
taskRouter.delete('/:taskId/comments/:commentId', asyncHandler(tc.deleteComment));
taskRouter.post('/:taskId/attachments', upload.single('file'), asyncHandler(tc.uploadAttachment));
taskRouter.get('/:taskId/attachments', asyncHandler(tc.listAttachments));

export const attachmentRouter = Router();
attachmentRouter.use(authenticate);
attachmentRouter.get('/:attachmentId/download', asyncHandler(tc.downloadAttachment));
attachmentRouter.delete('/:attachmentId', asyncHandler(tc.deleteAttachment));

export const notificationRouter = Router();
notificationRouter.use(authenticate);
notificationRouter.get('/', asyncHandler(tc.listNotifications));
notificationRouter.get('/unread-count', asyncHandler(tc.unreadCount));
notificationRouter.post('/read-all', asyncHandler(tc.readAll));
notificationRouter.patch('/:id/read', asyncHandler(tc.markRead));
