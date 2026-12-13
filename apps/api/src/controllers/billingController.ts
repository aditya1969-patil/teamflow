import type { Request, Response } from 'express';
import * as billing from '../services/billingService.js';
import { ok } from '../utils/helpers.js';
import { badRequest } from '../utils/errors.js';

export const getBilling = async (req: Request, res: Response) => ok(res, await billing.getBilling(req.workspaceId!));
export const createCheckout = async (req: Request, res: Response) => ok(res, await billing.createCheckout(req.workspaceId!), 201);
export const verifyCheckout = async (req: Request, res: Response) => ok(res, await billing.verifyCheckout(req.workspaceId!, req.body));
export const createAddSeatsCheckout = async (req: Request, res: Response) => ok(res, await billing.createAddSeatsCheckout(req.workspaceId!, req.body.count), 201);
export const cancelBilling = async (req: Request, res: Response) => ok(res, await billing.cancelBilling(req.workspaceId!));

/** Razorpay webhook — req.body is the RAW Buffer (express.raw in app.ts). */
export async function razorpayWebhook(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body)) throw badRequest('Invalid webhook body');
  const result = await billing.handleWebhook(
    req.body,
    req.headers['x-razorpay-signature'] as string | undefined,
    req.headers['x-razorpay-event-id'] as string | undefined,
  );
  return ok(res, result);
}
