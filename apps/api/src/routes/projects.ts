import { Router } from 'express';
import { asyncHandler } from '../utils/helpers.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import * as pc from '../controllers/projectController.js';
import { updateProjectSchema, createTaskSchema } from '@teamflow/shared';

// Project/task tenant checks happen in services via resolveProjectMembership /
// resolveTaskMembership (project -> workspace -> membership chain).
export const projectRouter = Router();
projectRouter.use(authenticate);
projectRouter.get('/:projectId', asyncHandler(pc.getProject));
projectRouter.patch('/:projectId', validate(updateProjectSchema), asyncHandler(pc.updateProject));
projectRouter.delete('/:projectId', asyncHandler(pc.deleteProject));
projectRouter.post('/:projectId/archive', asyncHandler(pc.archiveProject));
projectRouter.get('/:projectId/tasks', asyncHandler(pc.listProjectTasks));
projectRouter.post('/:projectId/tasks', validate(createTaskSchema), asyncHandler(pc.createTask));
projectRouter.get('/:projectId/activity', asyncHandler(pc.projectActivity));
