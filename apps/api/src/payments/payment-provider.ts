export type PaymentMethod = 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';

export type NormalizedPaymentStatus =
  | 'INITIALIZED'
  | 'PENDING'
  | 'CONFIRMED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface InitializePaymentInput {
  merchantTransactionReference: string;
  amount: number;
  currency: 'XOF';
  paymentMethod: PaymentMethod;
  customerPhone: string | null;
  successUrl: string;
  failedUrl: string;
  notifyUrl: string;
}

export interface InitializedPayment {
  providerTransactionId: string | null;
  merchantTransactionReference: string;
  checkoutUrl: string | null;
  notifyToken: string | null;
  expiresAt: Date;
  status: NormalizedPaymentStatus;
  rawStatus: string;
}

export interface ProviderPaymentStatus {
  status: NormalizedPaymentStatus;
  rawStatus: string;
  providerTransactionId: string | null;
  amount: number | null;
  currency: string | null;
  merchantTransactionReference: string | null;
}

export interface WebhookVerification {
  valid: boolean;
  providerEventId: string | null;
  providerStatus: string;
  merchantTransactionReference: string | null;
  providerTransactionId: string | null;
  amount: number | null;
  currency: string | null;
  notifyToken?: string;
}

export interface PaymentProvider {
  readonly name: 'SIMULATED' | 'CINETPAY';
  readonly availableMethods: readonly PaymentMethod[];
  initialize(input: InitializePaymentInput): Promise<InitializedPayment>;
  getPaymentStatus(identifier: string): Promise<ProviderPaymentStatus>;
  verifyWebhook(rawBody: Buffer, headers: Readonly<Record<string, string | undefined>>): Promise<WebhookVerification>;
  normalizePaymentStatus(rawStatus: string): NormalizedPaymentStatus;
  handleProviderError(reason: unknown): Error;
}
