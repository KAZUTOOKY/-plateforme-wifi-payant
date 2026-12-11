import { BadGatewayException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  InitializedPayment,
  InitializePaymentInput,
  PaymentProvider,
  ProviderPaymentStatus,
  WebhookVerification,
} from './payment-provider';

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'SIMULATED' as const;
  readonly availableMethods = ['ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE'] as const;

  async initialize(input: InitializePaymentInput): Promise<InitializedPayment> {
    const transactionId = `MOCK-${randomUUID()}`;
    return {
      providerTransactionId: transactionId,
      merchantTransactionReference: input.merchantTransactionReference,
      checkoutUrl: null,
      notifyToken: null,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      status: 'PENDING',
      rawStatus: 'PENDING',
    };
  }

  async getPaymentStatus(identifier: string): Promise<ProviderPaymentStatus> {
    return {
      status: 'PENDING',
      rawStatus: 'PENDING',
      providerTransactionId: identifier,
      amount: null,
      currency: null,
      merchantTransactionReference: null,
    };
  }

  async verifyWebhook(): Promise<WebhookVerification> {
    return {
      valid: false,
      providerEventId: null,
      providerStatus: 'UNAVAILABLE',
      merchantTransactionReference: null,
      providerTransactionId: null,
      amount: null,
      currency: null,
    };
  }

  normalizePaymentStatus(rawStatus: string) {
    if (rawStatus === 'SUCCESS' || rawStatus === 'CONFIRMED') return 'CONFIRMED';
    if (rawStatus === 'FAILED') return 'FAILED';
    if (rawStatus === 'CANCELLED') return 'CANCELLED';
    if (rawStatus === 'EXPIRED') return 'EXPIRED';
    if (rawStatus === 'PENDING' || rawStatus === 'INITIATED') return 'PENDING';
    return 'UNKNOWN';
  }

  handleProviderError(reason: unknown): Error {
    return reason instanceof Error
      ? new BadGatewayException(`Le fournisseur simulé est indisponible: ${reason.message}`)
      : new BadGatewayException('Le fournisseur simulé est indisponible.');
  }
}
