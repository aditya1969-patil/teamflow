import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { env } from '../config/env.js';

/*
 * Payment gateway abstraction (the one class-based driver: a gateway holds
 * credentials/client state, unlike the stateless function services).
 * Services depend on the PaymentGateway interface only, so tests inject a
 * mock via setPaymentGatewayForTests() and no test ever calls Razorpay.
 */
export interface CreatedOrder { id: string; amount: number; currency: string; }

export interface PaymentGateway {
  readonly keyId: string;
  createOrder(amountPaise: number, currency: string, receipt: string): Promise<CreatedOrder>;
  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean;
  verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean;
}

/** Constant-time HMAC-SHA256 hex comparison; length mismatch is a clean false. */
export function hmacMatches(secret: string, payload: Buffer | string, signature: string): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class RazorpayGateway implements PaymentGateway {
  readonly keyId: string;
  private readonly keySecret: string;
  private readonly webhookSecret: string;
  private client: Razorpay | null = null;

  constructor(keyId: string, keySecret: string, webhookSecret: string) {
    this.keyId = keyId;
    this.keySecret = keySecret;
    this.webhookSecret = webhookSecret;
  }

  async createOrder(amountPaise: number, currency: string, receipt: string): Promise<CreatedOrder> {
    this.client ??= new Razorpay({ key_id: this.keyId, key_secret: this.keySecret });
    const order = await this.client.orders.create({ amount: amountPaise, currency, receipt, payment_capture: true });
    return { id: order.id, amount: Number(order.amount), currency: order.currency };
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    // Razorpay checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
    return hmacMatches(this.keySecret, `${orderId}|${paymentId}`, signature);
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
    // Webhook signature is over the RAW request body — never re-serialised JSON.
    return hmacMatches(this.webhookSecret, rawBody, signature);
  }
}

let override: PaymentGateway | null = null;
let cached: RazorpayGateway | null = null;

/** Test seam: inject a mock gateway (or null to restore env-based behaviour). */
export function setPaymentGatewayForTests(gateway: PaymentGateway | null): void {
  override = gateway;
}

/** True when checkout can actually charge: key pair present (or a mock injected). */
export function isBillingConfigured(): boolean {
  return override !== null || Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}

/**
 * Factory: null when no Razorpay config at all. A webhook-secret-only config
 * still yields a gateway (signature checks work; checkout stays 503 via
 * isBillingConfigured()).
 */
export function getPaymentGateway(): PaymentGateway | null {
  if (override) return override;
  if (!env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_SECRET && !env.RAZORPAY_WEBHOOK_SECRET) return null;
  cached ??= new RazorpayGateway(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET);
  return cached;
}

export function getRazorpayKeyId(): string | null {
  const gateway = getPaymentGateway();
  return gateway?.keyId ? gateway.keyId : null;
}
