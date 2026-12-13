import { Router } from 'express';
import { asyncHandler } from '../utils/helpers.js';
import { validate } from '../middleware/validate.js';
import { authenticate, requireWorkspaceMember, requireMinRole } from '../middleware/auth.js';
import * as c from '../controllers/workspaceController.js';
import * as pc from '../controllers/projectController.js';
import * as bc from '../controllers/billingController.js';
import { createWorkspaceSchema, updateWorkspaceSchema, updateMemberRoleSchema, inviteSchema, createProjectSchema, acceptInviteSchema, checkoutSchema, verifyPaymentSchema, addSeatsSchema } from '@teamflow/shared';

export const workspaceRouter = Router();
workspaceRouter.use(authenticate);
workspaceRouter.post('/', validate(createWorkspaceSchema), asyncHandler(c.createWorkspace));
workspaceRouter.get('/', asyncHandler(c.listWorkspaces));
workspaceRouter.get('/:workspaceId', requireWorkspaceMember(), asyncHandler(c.getWorkspace));
workspaceRouter.patch('/:workspaceId', requireWorkspaceMember(), requireMinRole('admin'), validate(updateWorkspaceSchema), asyncHandler(c.updateWorkspace));
workspaceRouter.delete('/:workspaceId', requireWorkspaceMember(), requireMinRole('owner'), asyncHandler(c.deleteWorkspace));
workspaceRouter.get('/:workspaceId/members', requireWorkspaceMember(), asyncHandler(c.listMembers));
workspaceRouter.patch('/:workspaceId/members/:memberId', requireWorkspaceMember(), requireMinRole('admin'), validate(updateMemberRoleSchema), asyncHandler(c.updateMemberRole));
workspaceRouter.delete('/:workspaceId/members/:memberId', requireWorkspaceMember(), requireMinRole('admin'), asyncHandler(c.removeMember));
workspaceRouter.post('/:workspaceId/invites', requireWorkspaceMember(), requireMinRole('admin'), validate(inviteSchema), asyncHandler(c.createInvite));
workspaceRouter.get('/:workspaceId/invites', requireWorkspaceMember(), requireMinRole('admin'), asyncHandler(c.listInvites));
workspaceRouter.delete('/:workspaceId/invites/:inviteId', requireWorkspaceMember(), requireMinRole('admin'), asyncHandler(c.revokeInvite));
workspaceRouter.post('/:workspaceId/projects', requireWorkspaceMember(), requireMinRole('admin'), validate(createProjectSchema), asyncHandler(pc.createProject));
workspaceRouter.get('/:workspaceId/projects', requireWorkspaceMember(), asyncHandler(pc.listProjects));
workspaceRouter.get('/:workspaceId/dashboard', requireWorkspaceMember(), asyncHandler(c.dashboard));
workspaceRouter.get('/:workspaceId/analytics', requireWorkspaceMember(), asyncHandler(c.analytics));
workspaceRouter.get('/:workspaceId/search', requireWorkspaceMember(), asyncHandler(c.search));
workspaceRouter.get('/:workspaceId/activity', requireWorkspaceMember(), asyncHandler(c.activity));
// Billing: any member may view; only the Owner can pay/cancel.
workspaceRouter.get('/:workspaceId/billing', requireWorkspaceMember(), asyncHandler(bc.getBilling));
workspaceRouter.post('/:workspaceId/billing/checkout', requireWorkspaceMember(), requireMinRole('owner'), validate(checkoutSchema), asyncHandler(bc.createCheckout));
workspaceRouter.post('/:workspaceId/billing/verify', requireWorkspaceMember(), requireMinRole('owner'), validate(verifyPaymentSchema), asyncHandler(bc.verifyCheckout));
workspaceRouter.post('/:workspaceId/billing/seats', requireWorkspaceMember(), requireMinRole('owner'), validate(addSeatsSchema), asyncHandler(bc.createAddSeatsCheckout));
workspaceRouter.post('/:workspaceId/billing/cancel', requireWorkspaceMember(), requireMinRole('owner'), asyncHandler(bc.cancelBilling));

export const inviteRouter = Router();
inviteRouter.post('/accept', authenticate, validate(acceptInviteSchema), asyncHandler(c.acceptInvite));
inviteRouter.post('/:inviteId/accept', authenticate, asyncHandler(c.acceptInviteById));
inviteRouter.post('/:inviteId/decline', authenticate, asyncHandler(c.declineInvite));
