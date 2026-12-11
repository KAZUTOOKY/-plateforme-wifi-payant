import { BadGatewayException, Injectable } from '@nestjs/common';
import {
  CinetPayClient,
  parseNotification,
  verifyNotification,
} from 'cinetpay-js';
import { createHash, timingSafeEqual } from 'node:crypto';
import type {
  InitializedPayment,
  InitializePaymentInput,
  PaymentProvider,
  ProviderPaymentStatus,
  WebhookVerification,
} from './payment-provider';

@Injectable()
export class CinetPayPaymentProvider implements PaymentProvider {
  readonly name = 'CINETPAY' as const;
  readonly availableMethods = ['ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE'] as const;
  private readonly client: CinetPayClient | null;

  constructor() {
    const apiKey = process.env.CINETPAY_API_KEY_CI?.trim();
    const apiPassword = process.env.CINETPAY_API_PASSWORD_CI?.trim();
    if (!apiKey || !apiPassword) {
      this.client = null;
      return;
    }
    this.client = new CinetPayClient({
      credentials: { CI: { apiKey, apiPassword } },
      timeout: 30_000,
      forceIPv4: true,
      logger: {
        debug() {},
        warn() {},
        error() {},
      },
    });
  }

  private requireClient() {
    if (!this.client) throw new BadGatewayException('CinetPay n’est pas configuré côté serveur.');
    return this.client;
  }

  async initialize(input: InitializePaymentInput): Promise<InitializedPayment> {
    const paymentMethod = {
      ORANGE_MONEY: 'OM_CI',
      MTN_MOBILE_MONEY: 'MTN_CI',
      WAVE: 'WAVE_CI',
    } as const;
    const response = await this.requireClient().payment.initialize({
      currency: 'XOF',
      merchantTransactionId: input.merchantTransactionReference,
      amount: input.amount,
      lang: 'fr',
      designation: `Forfait Wi-Fi ${input.merchantTransactionReference}`,
      clientEmail: 'client@wifi.invalid',
      clientFirstName: 'Client',
      clientLastName: 'WiFi',
      successUrl: input.successUrl,
      failedUrl: input.failedUrl,
      notifyUrl: input.notifyUrl,
      channel: 'PUSH',
      paymentMethod: paymentMethod[input.paymentMethod],
    }, 'CI');
    return {
      providerTransactionId: response.transactionId,
      merchantTransactionReference: response.merchantTransactionId,
      checkoutUrl: response.paymentUrl || null,
      notifyToken: response.notifyToken,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      status: this.normalizePaymentStatus(response.details.status),
      rawStatus: response.details.status,
    };
  }

  async getPaymentStatus(identifier: string): Promise<ProviderPaymentStatus> {
    const status = await this.requireClient().payment.getStatus(identifier, 'CI');
    return {
      status: this.normalizePaymentStatus(status.status),
      rawStatus: status.status,
      providerTransactionId: status.transactionId,
      amount: null,
      currency: 'XOF',
      merchantTransactionReference: status.merchantTransactionId,
    };
  }

  async verifyWebhook(
    rawBody: Buffer,
    _headers: Readonly<Record<string, string | undefined>>,
  ): Promise<WebhookVerification> {
    let notification;
    try {
      notification = parseNotification(rawBody.toString('utf8'));
    } catch {
      return {
        valid: false,
        providerEventId: null,
        providerStatus: 'INVALID',
        merchantTransactionReference: null,
        providerTransactionId: null,
        amount: null,
        currency: null,
      };
    }
    return {
      valid: true,
      providerEventId: notification.transactionId,
      providerStatus: 'NOTIFIED',
      merchantTransactionReference: notification.merchantTransactionId,
      providerTransactionId: notification.transactionId,
      amount: null,
      currency: 'XOF',
      notifyToken: notification.notifyToken,
    };
  }

  normalizePaymentStatus(rawStatus: string) {
    if (rawStatus === 'SUCCESS') return 'CONFIRMED';
    if (rawStatus === 'FAILED') return 'FAILED';
    if (rawStatus === 'CANCELLED') return 'CANCELLED';
    if (rawStatus === 'EXPIRED') return 'EXPIRED';
    if (rawStatus === 'INITIATED') return 'INITIALIZED';
    if (rawStatus === 'PENDING') return 'PENDING';
    return 'UNKNOWN';
  }

  handleProviderError(reason: unknown): Error {
    return new BadGatewayException(
      reason instanceof Error ? 'CinetPay est temporairement indisponible.' : 'CinetPay est indisponible.',
    );
  }

  verifyNotifyToken(expectedHash: string, receivedToken: string): boolean {
    const receivedHash = createHash('sha256').update(receivedToken).digest();
    const expected = Buffer.from(expectedHash, 'hex');
    return expected.length === receivedHash.length && timingSafeEqual(expected, receivedHash);
  }

  verifySdkNotifyToken(expectedToken: string, receivedToken: string): boolean {
    return verifyNotification(expectedToken, receivedToken);
  }
}
