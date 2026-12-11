import type { ValidityStartRule } from '@wifi/shared';
import { apiUrl } from '../api-base';

export type CustomerAccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION' | 'DELETED';

export interface CustomerProfile {
  id: string;
  phoneMasked: string | null;
  phoneVerified: boolean;
  status: CustomerAccountStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface CustomerIdentity {
  id: string;
  phoneMasked: string | null;
  phoneVerified: boolean;
  status: CustomerAccountStatus;
  createdAt: string;
}

export interface OtpChallengeResult {
  message: string;
  phoneMasked: string;
  expiresAt: string;
  resendAfterSeconds: number;
  simulationMode: true;
  testCode: string;
}

export interface CustomerPurchase {
  id: string;
  planId: string;
  amount: number;
  currency: 'XOF';
  durationSeconds: number;
  validitySeconds: number | null;
  validityStartRule: ValidityStartRule;
  status: string;
  createdAt: string;
  plan: {
    name: string;
    shortDescription: string | null;
    description: string | null;
  };
  conditions: string | null;
}

export interface PreparedCustomerPurchase {
  id: string;
  planId: string;
  planName: string;
  amount: number;
  currency: 'XOF';
  durationSeconds: number;
  validitySeconds: number | null;
  validityStartRule: ValidityStartRule;
  status: 'PENDING';
  createdAt: string;
}

export interface CustomerPayment {
  id: string;
  purchaseId: string;
  merchantTransactionReference: string;
  provider: 'SIMULATED' | 'CINETPAY';
  paymentMethod: 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';
  amount: number;
  currency: 'XOF';
  status: 'INITIALIZED' | 'PENDING' | 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN';
  checkoutUrl: string | null;
  confirmedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  simulationMode: boolean;
}

export interface CustomerAccessPass {
  id: string;
  purchaseId: string;
  planName: string;
  amount: number;
  currency: 'XOF';
  purchaseStatus: string;
  purchasedAt: string;
  initialSeconds: number;
  remainingSeconds: number;
  remainingSecondsAt?: string;
  status: string;
  activatedAt: string | null;
  expiresAt: string | null;
  simulationMode?: boolean;
  deviceBinding?: {
    status: string;
    identityType: string;
    fingerprint: string | null;
    boundAt: string;
    lastSeenAt: string | null;
  } | null;
};

export interface CustomerAccessTime {
  accessPassId: string;
  status: string;
  initialSeconds: number;
  remainingSeconds: number;
  remainingSecondsAt: string;
  activatedAt: string | null;
  expiresAt: string | null;
  validUntil: string | null;
  activeSessionStartedAt: string | null;
  deviceBindingStatus: string | null;
  simulationMode: boolean;
}

export interface CustomerSessionEvent {
  id: string;
  type: string;
  occurredAt: string;
  purchaseId: string;
  planName: string;
}

export interface PageResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export class CustomerApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'CustomerApiError';
  }
}

const REQUEST_TIMEOUT_MS = 8_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || isDate(value);
}

function isCustomerStatus(value: unknown): value is CustomerAccountStatus {
  return value === 'ACTIVE' ||
    value === 'SUSPENDED' ||
    value === 'PENDING_VERIFICATION' ||
    value === 'DELETED';
}

function parseCustomer(value: unknown): CustomerProfile {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !(typeof value.phoneMasked === 'string' || value.phoneMasked === null) ||
    typeof value.phoneVerified !== 'boolean' ||
    !isCustomerStatus(value.status) ||
    !isDate(value.createdAt) ||
    !isDate(value.updatedAt) ||
    !isNullableDate(value.lastLoginAt)
  ) {
    throw new CustomerApiError('Le profil client renvoyé par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    phoneMasked: value.phoneMasked,
    phoneVerified: value.phoneVerified,
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    lastLoginAt: value.lastLoginAt,
  };
}

function parseIdentity(value: unknown): CustomerIdentity {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !(typeof value.phoneMasked === 'string' || value.phoneMasked === null) ||
    typeof value.phoneVerified !== 'boolean' ||
    !isCustomerStatus(value.status) ||
    !isDate(value.createdAt)
  ) {
    throw new CustomerApiError('La session client renvoyée par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    phoneMasked: value.phoneMasked,
    phoneVerified: value.phoneVerified,
    status: value.status,
    createdAt: value.createdAt,
  };
}

function parseOtpChallenge(value: unknown): OtpChallengeResult {
  if (
    !isRecord(value) ||
    typeof value.message !== 'string' ||
    typeof value.phoneMasked !== 'string' ||
    !isDate(value.expiresAt) ||
    typeof value.resendAfterSeconds !== 'number' ||
    !Number.isSafeInteger(value.resendAfterSeconds) ||
    value.resendAfterSeconds <= 0 ||
    value.simulationMode !== true ||
    typeof value.testCode !== 'string' ||
    !/^\d{6}$/.test(value.testCode)
  ) {
    throw new CustomerApiError('La réponse OTP de test renvoyée par le serveur est invalide.', 500);
  }
  return {
    message: value.message,
    phoneMasked: value.phoneMasked,
    expiresAt: value.expiresAt,
    resendAfterSeconds: value.resendAfterSeconds,
    simulationMode: true,
    testCode: value.testCode,
  };
}

function parsePage<T>(
  value: unknown,
  parseItem: (item: unknown) => T,
): PageResult<T> {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !Number.isSafeInteger(value.page) ||
    !Number.isSafeInteger(value.pageSize) ||
    !Number.isSafeInteger(value.total) ||
    Number(value.page) < 1 ||
    Number(value.pageSize) < 1 ||
    Number(value.total) < 0
  ) {
    throw new CustomerApiError('L’historique renvoyé par le serveur est invalide.', 500);
  }
  return {
    items: value.items.map(parseItem),
    page: Number(value.page),
    pageSize: Number(value.pageSize),
    total: Number(value.total),
  };
}

function parsePurchase(value: unknown): CustomerPurchase {
  const validityRule = isRecord(value) ? value.validityStartRule : undefined;
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.planId !== 'string' ||
    !Number.isSafeInteger(value.amount) ||
    value.currency !== 'XOF' ||
    !Number.isSafeInteger(value.durationSeconds) ||
    !(
      value.validitySeconds === null ||
      (
        Number.isSafeInteger(value.validitySeconds) &&
        Number(value.validitySeconds) > 0
      )
    ) ||
    (validityRule !== 'PAYMENT_CONFIRMED' && validityRule !== 'FIRST_CONNECTION') ||
    typeof value.status !== 'string' ||
    !isDate(value.createdAt) ||
    !isRecord(value.plan) ||
    typeof value.plan.name !== 'string' ||
    !(typeof value.plan.shortDescription === 'string' || value.plan.shortDescription === null) ||
    !(typeof value.plan.description === 'string' || value.plan.description === null) ||
    !(typeof value.conditions === 'string' || value.conditions === null)
  ) {
    throw new CustomerApiError('Un achat renvoyé par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    planId: value.planId,
    amount: Number(value.amount),
    currency: 'XOF',
    durationSeconds: Number(value.durationSeconds),
    validitySeconds:
      value.validitySeconds === null ? null : Number(value.validitySeconds),
    validityStartRule: validityRule,
    status: value.status,
    createdAt: value.createdAt,
    plan: {
      name: value.plan.name,
      shortDescription: value.plan.shortDescription,
      description: value.plan.description,
    },
    conditions: value.conditions,
  };
}

function parsePreparedPurchase(value: unknown): PreparedCustomerPurchase {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.planId !== 'string' ||
    typeof value.planNameSnapshot !== 'string' ||
    !Number.isSafeInteger(value.amount) ||
    Number(value.amount) <= 0 ||
    value.currency !== 'XOF' ||
    !Number.isSafeInteger(value.durationSeconds) ||
    Number(value.durationSeconds) <= 0 ||
    !(
      value.validitySecondsSnapshot === null ||
      (
        Number.isSafeInteger(value.validitySecondsSnapshot) &&
        Number(value.validitySecondsSnapshot) > 0
      )
    ) ||
    (value.validityStartRule !== 'PAYMENT_CONFIRMED' &&
      value.validityStartRule !== 'FIRST_CONNECTION') ||
    value.status !== 'PENDING' ||
    !isDate(value.createdAt)
  ) {
    throw new CustomerApiError('La commande préparée renvoyée par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    planId: value.planId,
    planName: value.planNameSnapshot,
    amount: Number(value.amount),
    currency: 'XOF',
    durationSeconds: Number(value.durationSeconds),
    validitySeconds:
      value.validitySecondsSnapshot === null
        ? null
        : Number(value.validitySecondsSnapshot),
    validityStartRule: value.validityStartRule,
    status: 'PENDING',
    createdAt: value.createdAt,
  };
}

function parseAccessPass(value: unknown): CustomerAccessPass {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.purchaseId !== 'string' ||
    typeof value.planName !== 'string' ||
    !Number.isSafeInteger(value.amount) ||
    value.currency !== 'XOF' ||
    typeof value.purchaseStatus !== 'string' ||
    !isDate(value.purchasedAt) ||
    !Number.isSafeInteger(value.initialSeconds) ||
    !Number.isSafeInteger(value.remainingSeconds) ||
    !(value.remainingSecondsAt === undefined || isDate(value.remainingSecondsAt)) ||
    typeof value.status !== 'string' ||
    !isNullableDate(value.activatedAt) ||
    !isNullableDate(value.expiresAt)
  ) {
    throw new CustomerApiError('Un accès Wi-Fi renvoyé par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    purchaseId: value.purchaseId,
    planName: value.planName,
    amount: Number(value.amount),
    currency: 'XOF',
    purchaseStatus: value.purchaseStatus,
    purchasedAt: value.purchasedAt,
    initialSeconds: Number(value.initialSeconds),
    remainingSeconds: Number(value.remainingSeconds),
    ...(typeof value.remainingSecondsAt === 'string'
      ? { remainingSecondsAt: value.remainingSecondsAt }
      : {}),
    status: value.status,
    activatedAt: value.activatedAt,
    expiresAt: value.expiresAt,
    simulationMode: value.simulationMode === true,
    deviceBinding: isRecord(value.deviceBinding)
      ? {
          status: typeof value.deviceBinding.status === 'string' ? value.deviceBinding.status : 'REVOKED',
          identityType: typeof value.deviceBinding.identityType === 'string' ? value.deviceBinding.identityType : 'NETWORK_TOKEN',
          fingerprint: typeof value.deviceBinding.fingerprint === 'string' ? value.deviceBinding.fingerprint : null,
          boundAt: isDate(value.deviceBinding.boundAt) ? value.deviceBinding.boundAt : value.purchasedAt,
          lastSeenAt: typeof value.deviceBinding.lastSeenAt === 'string' ? value.deviceBinding.lastSeenAt : null,
        }
      : null,
  };
}

function parseSessionEvent(value: unknown): CustomerSessionEvent {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.type !== 'string' ||
    !isDate(value.occurredAt) ||
    typeof value.purchaseId !== 'string' ||
    typeof value.planName !== 'string'
  ) {
    throw new CustomerApiError('Un événement de session renvoyé par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    type: value.type,
    occurredAt: value.occurredAt,
    purchaseId: value.purchaseId,
    planName: value.planName,
  };
}

export function parseCustomerPurchasePage(value: unknown): PageResult<CustomerPurchase> {
  return parsePage(value, parsePurchase);
}

export function parseCustomerAccessPassPage(value: unknown): PageResult<CustomerAccessPass> {
  return parsePage(value, parseAccessPass);
}

export function parseCustomerSessionPage(value: unknown): PageResult<CustomerSessionEvent> {
  return parsePage(value, parseSessionEvent);
}

async function requestJson(path: string, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      const headers = new Headers(init?.headers);
      if (init?.body && !headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      response = await fetch(apiUrl(path), {
        ...init,
        headers,
        credentials: 'include',
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new CustomerApiError('Le serveur met trop de temps à répondre. Réessayez.', 0);
      }
      throw new CustomerApiError('Impossible de joindre le serveur. Vérifiez votre connexion.', 0);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new CustomerApiError('Le serveur a renvoyé une réponse illisible.', response.status);
    }
    if (!response.ok) {
      const message =
        isRecord(body) && typeof body.message === 'string'
          ? body.message
          : 'La demande n’a pas abouti. Réessayez.';
      throw new CustomerApiError(message, response.status);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestCustomerOtp(phone: string): Promise<OtpChallengeResult> {
  return parseOtpChallenge(await requestJson('/customer-auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  }));
}

export async function verifyCustomerOtp(
  phone: string,
  code: string,
): Promise<{ customer: CustomerIdentity; simulationMode: true }> {
  const value = await requestJson('/customer-auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ phone, code }),
  });
  if (!isRecord(value) || value.simulationMode !== true) {
    throw new CustomerApiError('La réponse de connexion renvoyée par le serveur est invalide.', 500);
  }
  return { customer: parseIdentity(value.customer), simulationMode: true };
}

export async function logoutCustomer(): Promise<void> {
  const value = await requestJson('/customer-auth/logout', { method: 'POST' });
  if (!isRecord(value) || value.loggedOut !== true) {
    throw new CustomerApiError('La déconnexion n’a pas été confirmée par le serveur.', 500);
  }
}

export async function getCustomerProfile(): Promise<CustomerProfile> {
  return parseCustomer(await requestJson('/customer/me'));
}

export async function getCustomerPurchases(page = 1): Promise<PageResult<CustomerPurchase>> {
  const query = new URLSearchParams({ page: String(page), pageSize: '10' });
  return parsePage(await requestJson(`/customer/me/purchases?${query}`), parsePurchase);
}

export async function getCustomerPurchase(id: string): Promise<CustomerPurchase> {
  return parsePurchase(await requestJson(`/customer/me/purchases/${encodeURIComponent(id)}`));
}

export async function prepareCustomerPurchase(planId: string): Promise<PreparedCustomerPurchase> {
  return parsePreparedPurchase(await requestJson('/customer/me/purchases', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  }));
}

export interface PaymentConfiguration {
  provider: 'CINETPAY' | 'MOCK';
  liveEnabled: boolean;
  simulationMode: boolean;
  currency: 'XOF';
  methods: Array<'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE'>;
}

function parseCustomerPayment(value: unknown): CustomerPayment {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.purchaseId !== 'string' ||
    typeof value.merchantTransactionReference !== 'string' ||
    !(value.provider === 'SIMULATED' || value.provider === 'CINETPAY') ||
    !['ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE'].includes(String(value.paymentMethod)) ||
    !Number.isSafeInteger(value.amount) ||
    value.currency !== 'XOF' ||
    typeof value.status !== 'string' ||
    !(typeof value.checkoutUrl === 'string' || value.checkoutUrl === null) ||
    !(typeof value.confirmedAt === 'string' || value.confirmedAt === null) ||
    !(typeof value.expiresAt === 'string' || value.expiresAt === null) ||
    !isDate(value.createdAt) ||
    typeof value.simulationMode !== 'boolean'
  ) {
    throw new CustomerApiError('La transaction de paiement renvoyée par le serveur est invalide.', 500);
  }
  return value as unknown as CustomerPayment;
}

export async function getPaymentConfiguration(): Promise<PaymentConfiguration> {
  const value = await requestJson('/payments/config');
  if (
    !isRecord(value) ||
    !(value.provider === 'CINETPAY' || value.provider === 'MOCK') ||
    typeof value.liveEnabled !== 'boolean' ||
    typeof value.simulationMode !== 'boolean' ||
    value.currency !== 'XOF' ||
    !Array.isArray(value.methods)
  ) {
    throw new CustomerApiError('La configuration des paiements renvoyée par le serveur est invalide.', 500);
  }
  return value as unknown as PaymentConfiguration;
}

export async function initializeCustomerPayment(
  purchaseId: string,
  paymentMethod: 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE',
): Promise<CustomerPayment> {
  return parseCustomerPayment(await requestJson(`/customer/me/purchases/${encodeURIComponent(purchaseId)}/payments`, {
    method: 'POST',
    body: JSON.stringify({ paymentMethod }),
  }));
}

export async function getCustomerPaymentStatus(paymentId: string): Promise<CustomerPayment> {
  return parseCustomerPayment(await requestJson(`/customer/me/payments/${encodeURIComponent(paymentId)}`));
}

export async function simulateCustomerPayment(
  paymentId: string,
  status: 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED',
): Promise<CustomerPayment> {
  return parseCustomerPayment(await requestJson(
    `/customer/me/payments/${encodeURIComponent(paymentId)}/simulate/${status}`,
    { method: 'POST' },
  ));
}

export async function getCustomerAccessTime(accessPassId: string): Promise<CustomerAccessTime> {
  const value = await requestJson(`/customer/me/access-passes/${encodeURIComponent(accessPassId)}/time`);
  if (
    !isRecord(value) ||
    typeof value.accessPassId !== 'string' ||
    typeof value.status !== 'string' ||
    !Number.isSafeInteger(value.initialSeconds) ||
    !Number.isSafeInteger(value.remainingSeconds) ||
    !isDate(value.remainingSecondsAt) ||
    !(value.activatedAt === null || isDate(value.activatedAt)) ||
    !(value.expiresAt === null || isDate(value.expiresAt)) ||
    !(value.validUntil === null || isDate(value.validUntil)) ||
    !(value.activeSessionStartedAt === null || isDate(value.activeSessionStartedAt)) ||
    !(value.deviceBindingStatus === null || typeof value.deviceBindingStatus === 'string') ||
    value.simulationMode !== true
  ) {
    throw new CustomerApiError('Le temps serveur renvoyé par le backend est invalide.', 500);
  }
  return value as unknown as CustomerAccessTime;
}

export async function getCustomerAccessPasses(page = 1): Promise<PageResult<CustomerAccessPass>> {
  const query = new URLSearchParams({ page: String(page), pageSize: '10' });
  return parsePage(await requestJson(`/customer/me/access-passes?${query}`), parseAccessPass);
}

export async function bindCustomerDevice(
  accessPassId: string,
  trustedDeviceIdentifier: string,
): Promise<CustomerAccessPass> {
  return parseAccessPass(await requestJson(`/customer/me/access-passes/${encodeURIComponent(accessPassId)}/bind-device`, {
    method: 'POST',
    body: JSON.stringify({
      identityType: 'NETWORK_TOKEN',
      trustedDeviceIdentifier,
    }),
  }));
}

export async function requestCustomerConnection(accessPassId: string): Promise<{ status: string; jobsCreated: number }> {
  const value = await requestJson(`/customer/me/access-passes/${encodeURIComponent(accessPassId)}/request-connection`, {
    method: 'POST',
  });
  if (!isRecord(value) || typeof value.status !== 'string' || !Number.isSafeInteger(value.jobsCreated)) {
    throw new CustomerApiError('La réponse de préparation d’accès est invalide.', 500);
  }
  return { status: value.status, jobsCreated: Number(value.jobsCreated) };
}

export async function getCustomerSessions(page = 1): Promise<PageResult<CustomerSessionEvent>> {
  const query = new URLSearchParams({ page: String(page), pageSize: '10' });
  return parsePage(await requestJson(`/customer/me/sessions?${query}`), parseSessionEvent);
}

export async function requestCustomerPhoneOtp(phone: string): Promise<OtpChallengeResult> {
  return parseOtpChallenge(await requestJson('/customer/me/phone/otp', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  }));
}

export async function changeCustomerPhone(
  phone: string,
  code: string,
): Promise<{ customer: CustomerIdentity; reauthenticationRequired: true }> {
  const value = await requestJson('/customer/me/phone', {
    method: 'PATCH',
    body: JSON.stringify({ phone, code }),
  });
  if (!isRecord(value) || value.reauthenticationRequired !== true) {
    throw new CustomerApiError('La réponse de modification du numéro est invalide.', 500);
  }
  return {
    customer: parseIdentity(value.customer),
    reauthenticationRequired: true,
  };
}
