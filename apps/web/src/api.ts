import type { DashboardStats, PlanStatus, ValidityStartRule } from '@wifi/shared';
import { apiUrl } from './api-base';
import type {
  CustomerAccessPass,
  CustomerAccountStatus,
  CustomerPurchase,
  CustomerSessionEvent,
  PageResult,
} from './portal/customer-api';
import {
  parseCustomerAccessPassPage,
  parseCustomerPurchasePage,
  parseCustomerSessionPage,
} from './portal/customer-api';

export interface AdminIdentity {
  id: string;
  email: string;
  role: string;
}

interface AuthResponse {
  accessToken: string;
  admin: AdminIdentity;
}

let accessToken: string | null = null;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function decodeResponse<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      typeof body.message === 'string'
        ? body.message
        : 'Une erreur est survenue.';
    throw new ApiError(message, response.status);
  }
  return body as T;
}

async function renewAccessToken(): Promise<boolean> {
  const response = await fetch(apiUrl('/auth/refresh'), {
    method: 'POST',
    credentials: 'include',
  });
  if (!response.ok) {
    accessToken = null;
    return false;
  }
  const result = await decodeResponse<AuthResponse>(response);
  accessToken = result.accessToken;
  return true;
}

export async function login(email: string, password: string): Promise<AdminIdentity> {
  const response = await fetch(apiUrl('/auth/login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const result = await decodeResponse<AuthResponse>(response);
  accessToken = result.accessToken;
  return result.admin;
}

export async function restoreSession(): Promise<AdminIdentity | null> {
  if (!(await renewAccessToken())) return null;
  const response = await request<{ id: string; email: string; role: string }>('/auth/me');
  return response;
}

export async function logout(): Promise<void> {
  try {
    await request<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' });
  } finally {
    accessToken = null;
  }
}

export async function getDashboardStats(): Promise<DashboardStats> {
  return request<DashboardStats>('/dashboard/stats');
}

export interface DashboardOverview {
  period: { period: string; start: string; end: string; timezone: string };
  customers: { total: number; today: number; week: number; month: number; suspended: number };
  sales: { today: number; week: number; month: number; pending: number; cancelled: number };
  revenue: { today: number; week: number; month: number; historical: number; period: number; confirmedCount: number; currency: 'XOF' };
  wifi: { activeSessions: number; pausedPasses: number; activePasses: number; expiredPasses: number; provisioningErrors: number };
  network: { routersConfigured: number; routersConnected: number; routersDisconnected: number; wireGuard: string; radius: string; tasksPending: number; lastCommunicationAt: string | null };
  mode: string;
  generatedAt: string;
}

async function dashboardGet<T>(path: string, period: string, from?: string, to?: string): Promise<T> {
  const params = new URLSearchParams({ period });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return request<T>(`/admin/dashboard/${path}?${params}`);
}

export function getAdminDashboardOverview(period = '30d', from?: string, to?: string) {
  return dashboardGet<DashboardOverview>('overview', period, from, to);
}
export function getAdminDashboardRevenue(period = '30d', from?: string, to?: string) {
  return dashboardGet<{ items: Array<{ date: string; amount: number }>; currency: string; period: { start: string; end: string; timezone: string } }>('revenue', period, from, to).then((result) => result.items);
}
export function getAdminDashboardSales(period = '30d', from?: string, to?: string) {
  return dashboardGet<{ items: Array<{ date: string; count: number }> }>('sales', period, from, to).then((result) => result.items);
}
export function getAdminDashboardSessions(period = '30d', from?: string, to?: string) {
  return dashboardGet<Array<{ date: string; started: number; ended: number }>>('sessions', period, from, to);
}
export function getAdminDashboardPaymentMethods(period = '30d', from?: string, to?: string) {
  return dashboardGet<Array<{ method: string; count: number; amount: number }>>('payment-methods', period, from, to);
}
export function getAdminDashboardPopularPlans(period = '30d', from?: string, to?: string) {
  return dashboardGet<Array<{ name: string; count: number; amount: number }>>('popular-plans', period, from, to);
}
export function getAdminDashboardActivity(page = 1, pageSize = 20) {
  return request<PageResult<{ id: string; type: string; description: string; severity: string; resource: string; resourceId: string | null; createdAt: string }>>(`/admin/dashboard/activity?page=${page}&pageSize=${pageSize}`);
}
export function getAdminDashboardAlerts() {
  return request<{ items: Array<{ id: string; severity: string; title: string; description: string; status: string }>; generatedAt: string }>('/admin/dashboard/alerts');
}
export function getAdminDashboardSystemHealth() {
  return request<{ components: Array<{ name: string; status: string; lastCheckedAt: string; details: string }>; generatedAt: string }>('/admin/dashboard/system-health');
}
export function downloadAdminDashboardCsv(period = '30d', from?: string, to?: string) {
  const params = new URLSearchParams({ period });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  window.location.assign(apiUrl(`/admin/dashboard/export.csv?${params}`));
}

export interface AdminPlan {
  id: string;
  name: string;
  shortDescription: string | null;
  description: string | null;
  icon: string | null;
  price: number;
  currency: 'XOF';
  durationSeconds: number;
  validitySeconds: number | null;
  validityStartRule: ValidityStartRule;
  downloadSpeedLimitKbps: number | null;
  uploadSpeedLimitKbps: number | null;
  dataQuotaBytes: string | null;
  conditions: string | null;
  status: PlanStatus;
  displayOrder: number;
  featured: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  purchaseCount: number;
}

export interface AdminPlanInput {
  name: string;
  shortDescription: string | null;
  description: string | null;
  icon: string | null;
  price: number;
  currency: 'XOF';
  durationHours: number;
  durationMinutes: number;
  durationSecondsRemainder: number;
  validitySeconds?: number | null;
  validityAmount?: number;
  validityUnit?: 'HOURS' | 'DAYS';
  validityStartRule: ValidityStartRule;
  downloadSpeedLimitKbps: number | null;
  uploadSpeedLimitKbps: number | null;
  dataQuotaBytes: string | null;
  conditions: string | null;
  displayOrder: number;
  featured: boolean;
}

function isPlanStatus(value: unknown): value is PlanStatus {
  return value === 'DRAFT' || value === 'ACTIVE' || value === 'INACTIVE' || value === 'ARCHIVED';
}

function isValidityStartRule(value: unknown): value is ValidityStartRule {
  return value === 'PAYMENT_CONFIRMED' || value === 'FIRST_CONNECTION';
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || isValidDate(value);
}

function isPositiveIntegerOrNull(value: unknown): value is number | null {
  return value === null ||
    (Number.isSafeInteger(value) && Number(value) > 0);
}

function parseAdminPlan(value: unknown): AdminPlan {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    !(typeof value.shortDescription === 'string' || value.shortDescription === null) ||
    !(typeof value.description === 'string' || value.description === null) ||
    !(typeof value.icon === 'string' || value.icon === null) ||
    !Number.isSafeInteger(value.price) ||
    Number(value.price) <= 0 ||
    value.currency !== 'XOF' ||
    !Number.isSafeInteger(value.durationSeconds) ||
    Number(value.durationSeconds) <= 0 ||
    !isPositiveIntegerOrNull(value.validitySeconds) ||
    !isValidityStartRule(value.validityStartRule) ||
    !isPositiveIntegerOrNull(value.downloadSpeedLimitKbps) ||
    !isPositiveIntegerOrNull(value.uploadSpeedLimitKbps) ||
    !(
      value.dataQuotaBytes === null ||
      (typeof value.dataQuotaBytes === 'string' && /^[1-9]\d{0,17}$/.test(value.dataQuotaBytes))
    ) ||
    !(typeof value.conditions === 'string' || value.conditions === null) ||
    !isPlanStatus(value.status) ||
    !Number.isSafeInteger(value.displayOrder) ||
    Number(value.displayOrder) < 0 ||
    typeof value.featured !== 'boolean' ||
    !isNullableDate(value.archivedAt) ||
    !isValidDate(value.createdAt) ||
    !isValidDate(value.updatedAt) ||
    !Number.isSafeInteger(value.purchaseCount) ||
    Number(value.purchaseCount) < 0
  ) {
    throw new ApiError('Un forfait renvoyé par le serveur est invalide.', 500);
  }
  return {
    id: value.id,
    name: value.name,
    shortDescription: value.shortDescription,
    description: value.description,
    icon: value.icon,
    price: Number(value.price),
    currency: 'XOF',
    durationSeconds: Number(value.durationSeconds),
    validitySeconds: value.validitySeconds === null ? null : Number(value.validitySeconds),
    validityStartRule: value.validityStartRule,
    downloadSpeedLimitKbps:
      value.downloadSpeedLimitKbps === null ? null : Number(value.downloadSpeedLimitKbps),
    uploadSpeedLimitKbps:
      value.uploadSpeedLimitKbps === null ? null : Number(value.uploadSpeedLimitKbps),
    dataQuotaBytes: value.dataQuotaBytes,
    conditions: value.conditions,
    status: value.status,
    displayOrder: Number(value.displayOrder),
    featured: value.featured,
    archivedAt: value.archivedAt,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    purchaseCount: Number(value.purchaseCount),
  };
}

export async function getAdminPlans(query: {
  q?: string;
  status?: PlanStatus;
  sortBy?: 'displayOrder' | 'name' | 'price' | 'createdAt' | 'updatedAt';
  sortDirection?: 'asc' | 'desc';
  page?: number;
}): Promise<PageResult<AdminPlan>> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const response = await request<unknown>(`/admin/plans?${search}`);
  if (
    !isRecord(response) ||
    !Array.isArray(response.items) ||
    !Number.isSafeInteger(response.page) ||
    Number(response.page) < 1 ||
    !Number.isSafeInteger(response.pageSize) ||
    Number(response.pageSize) < 1 ||
    !Number.isSafeInteger(response.total) ||
    Number(response.total) < 0
  ) {
    throw new ApiError('La liste des forfaits renvoyée par le serveur est invalide.', 500);
  }
  return {
    items: response.items.map(parseAdminPlan),
    page: Number(response.page),
    pageSize: Number(response.pageSize),
    total: Number(response.total),
  };
}

export async function getAdminPlan(planId: string): Promise<AdminPlan> {
  return parseAdminPlan(await request<unknown>(`/admin/plans/${encodeURIComponent(planId)}`));
}

export async function createAdminPlan(input: AdminPlanInput): Promise<AdminPlan> {
  return parseAdminPlan(await request<unknown>('/admin/plans', {
    method: 'POST',
    body: JSON.stringify(input),
  }));
}

export async function updateAdminPlan(planId: string, input: AdminPlanInput): Promise<AdminPlan> {
  return parseAdminPlan(await request<unknown>(`/admin/plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  }));
}

export async function updateAdminPlanStatus(
  planId: string,
  status: PlanStatus,
): Promise<AdminPlan> {
  return parseAdminPlan(await request<unknown>(`/admin/plans/${encodeURIComponent(planId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }));
}

export async function duplicateAdminPlan(planId: string): Promise<AdminPlan> {
  return parseAdminPlan(await request<unknown>(`/admin/plans/${encodeURIComponent(planId)}/duplicate`, {
    method: 'POST',
  }));
}

export interface AdminCustomerSummary {
  id: string;
  phoneMasked: string | null;
  status: CustomerAccountStatus;
  createdAt: string;
  lastLoginAt: string | null;
  purchaseCount: number;
  accessPassCount: number;
}

export interface AdminCustomerProfile {
  id: string;
  phoneMasked: string | null;
  phoneVerified: boolean;
  status: CustomerAccountStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AdminCustomerNote {
  id: string;
  content: string;
  createdAt: string;
  authorAdmin: { name: string } | null;
}

export interface AdminCustomerAuditEntry {
  id: string;
  action: string;
  details: unknown;
  createdAt: string;
  adminId: string | null;
}

export interface AdminCustomerDetails {
  customer: AdminCustomerProfile;
  purchases: PageResult<CustomerPurchase>;
  accessPasses: PageResult<CustomerAccessPass>;
  sessions: PageResult<CustomerSessionEvent>;
  notes: AdminCustomerNote[];
  auditLogs: AdminCustomerAuditEntry[];
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isCustomerStatus(value: unknown): value is CustomerAccountStatus {
  return value === 'ACTIVE' ||
    value === 'SUSPENDED' ||
    value === 'PENDING_VERIFICATION' ||
    value === 'DELETED';
}

export async function getAdminCustomers(query: {
  q?: string;
  status?: CustomerAccountStatus;
  page?: number;
}): Promise<PageResult<AdminCustomerSummary>> {
  const search = new URLSearchParams();
  if (query.q) search.set('q', query.q);
  if (query.status) search.set('status', query.status);
  if (query.page) search.set('page', String(query.page));
  const response = await request<unknown>(`/admin/customers?${search}`);
  if (
    !isRecord(response) ||
    !Array.isArray(response.items) ||
    !Number.isSafeInteger(response.page) ||
    !Number.isSafeInteger(response.pageSize) ||
    !Number.isSafeInteger(response.total)
  ) {
    throw new ApiError('La liste des clients renvoyée par le serveur est invalide.', 500);
  }
  const items = response.items.map((item): AdminCustomerSummary => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !(typeof item.phoneMasked === 'string' || item.phoneMasked === null) ||
      !isCustomerStatus(item.status) ||
      !isValidDate(item.createdAt) ||
      !(item.lastLoginAt === null || isValidDate(item.lastLoginAt)) ||
      !Number.isSafeInteger(item.purchaseCount) ||
      !Number.isSafeInteger(item.accessPassCount)
    ) {
      throw new ApiError('Une fiche client renvoyée par le serveur est invalide.', 500);
    }
    return {
      id: item.id,
      phoneMasked: item.phoneMasked,
      status: item.status,
      createdAt: item.createdAt,
      lastLoginAt: item.lastLoginAt,
      purchaseCount: Number(item.purchaseCount),
      accessPassCount: Number(item.accessPassCount),
    };
  });
  return {
    items,
    page: Number(response.page),
    pageSize: Number(response.pageSize),
    total: Number(response.total),
  };
}

export async function getAdminCustomer(customerId: string): Promise<AdminCustomerDetails> {
  const response = await request<unknown>(`/admin/customers/${encodeURIComponent(customerId)}`);
  if (
    !isRecord(response) ||
    !isRecord(response.customer) ||
    typeof response.customer.id !== 'string' ||
    !(typeof response.customer.phoneMasked === 'string' || response.customer.phoneMasked === null) ||
    typeof response.customer.phoneVerified !== 'boolean' ||
    !isCustomerStatus(response.customer.status) ||
    !isValidDate(response.customer.createdAt) ||
    !isValidDate(response.customer.updatedAt) ||
    !(response.customer.lastLoginAt === null || isValidDate(response.customer.lastLoginAt)) ||
    !isRecord(response.purchases) ||
    !Array.isArray(response.purchases.items) ||
    !isRecord(response.accessPasses) ||
    !Array.isArray(response.accessPasses.items) ||
    !isRecord(response.sessions) ||
    !Array.isArray(response.sessions.items) ||
    !Array.isArray(response.notes) ||
    !Array.isArray(response.auditLogs)
  ) {
    throw new ApiError('La fiche client renvoyée par le serveur est invalide.', 500);
  }
  const customer: AdminCustomerProfile = {
    id: response.customer.id,
    phoneMasked: response.customer.phoneMasked,
    phoneVerified: response.customer.phoneVerified,
    status: response.customer.status,
    createdAt: response.customer.createdAt,
    updatedAt: response.customer.updatedAt,
    lastLoginAt: response.customer.lastLoginAt,
  };
  const notes = response.notes.map((note): AdminCustomerNote => {
    if (
      !isRecord(note) ||
      typeof note.id !== 'string' ||
      typeof note.content !== 'string' ||
      !isValidDate(note.createdAt)
    ) {
      throw new ApiError('Une note client renvoyée par le serveur est invalide.', 500);
    }
    const authorAdmin = note.authorAdmin;
    let parsedAuthor: { name: string } | null;
    if (authorAdmin === null) {
      parsedAuthor = null;
    } else if (isRecord(authorAdmin) && typeof authorAdmin.name === 'string') {
      parsedAuthor = { name: authorAdmin.name };
    } else {
      throw new ApiError('Une note client renvoyée par le serveur est invalide.', 500);
    }
    return {
      id: note.id,
      content: note.content,
      createdAt: note.createdAt,
      authorAdmin: parsedAuthor,
    };
  });
  const auditLogs = response.auditLogs.map((entry): AdminCustomerAuditEntry => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      typeof entry.action !== 'string' ||
      !isValidDate(entry.createdAt) ||
      !(entry.adminId === null || typeof entry.adminId === 'string')
    ) {
      throw new ApiError('Un événement client renvoyé par le serveur est invalide.', 500);
    }
    return {
      id: entry.id,
      action: entry.action,
      details: entry.details,
      createdAt: entry.createdAt,
      adminId: entry.adminId,
    };
  });
  return {
    customer,
    purchases: parseCustomerPurchasePage(response.purchases),
    accessPasses: parseCustomerAccessPassPage(response.accessPasses),
    sessions: parseCustomerSessionPage(response.sessions),
    notes,
    auditLogs,
  };
}

export async function updateAdminCustomerStatus(
  customerId: string,
  status: 'ACTIVE' | 'SUSPENDED',
  reason: string,
): Promise<void> {
  await request(`/admin/customers/${encodeURIComponent(customerId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, reason }),
  });
}

export async function addAdminCustomerNote(
  customerId: string,
  content: string,
): Promise<void> {
  await request(`/admin/customers/${encodeURIComponent(customerId)}/notes`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export interface AdminPaymentEvent {
  id: string;
  providerStatus: string;
  eventType: string;
  signatureVerified: boolean;
  receivedAt: string;
  processedAt: string | null;
  processingStatus: string;
}

export interface AdminPayment {
  id: string;
  purchaseId: string;
  purchaseReference: string;
  planName: string;
  customerId: string;
  amount: number;
  currency: 'XOF';
  paymentMethod: 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';
  provider: 'SIMULATED' | 'CINETPAY';
  merchantTransactionReference: string;
  providerTransactionId: string | null;
  status: 'INITIALIZED' | 'PENDING' | 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN';
  checkoutUrl: string | null;
  confirmedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  events: AdminPaymentEvent[];
}

export async function getAdminPayments(query: {
  q?: string;
  status?: AdminPayment['status'];
  paymentMethod?: AdminPayment['paymentMethod'];
  page?: number;
}): Promise<PageResult<AdminPayment>> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const response = await request<unknown>(`/admin/payments?${search}`);
  if (!isRecord(response) || !Array.isArray(response.items) || !Array.isArray(response.items)) {
    throw new ApiError('La liste des paiements renvoyée par le serveur est invalide.', 500);
  }
  return response as unknown as PageResult<AdminPayment>;
}

export async function getAdminPayment(paymentId: string): Promise<AdminPayment> {
  return await request<AdminPayment>(`/admin/payments/${encodeURIComponent(paymentId)}`);
}

export async function verifyAdminPayment(paymentId: string): Promise<AdminPayment> {
  return await request<AdminPayment>(`/admin/payments/${encodeURIComponent(paymentId)}/verify`, {
    method: 'POST',
  });
}

export interface AdminAccessPass {
  id: string;
  purchaseId: string;
  planName: string;
  amount: number;
  currency: 'XOF';
  purchasedAt: string;
  purchaseStatus: string;
  initialSeconds: number;
  remainingSeconds: number;
  status: string;
  activatedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  deviceBinding: {
    status: string;
    identityType: string;
    fingerprint: string | null;
    boundAt: string;
    lastSeenAt: string | null;
  } | null;
  accessEvents: Array<{
    id: string;
    eventType: string;
    previousStatus: string | null;
    newStatus: string | null;
    source: string;
    createdAt: string;
  }>;
  provisioningJobs: Array<{
    id: string;
    operation: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    nextAttemptAt: string;
    lastErrorCode: string | null;
    createdAt: string;
  }>;
  simulationMode: boolean;
}

export async function getAdminAccessPasses(query: {
  status?: string;
  page?: number;
}): Promise<PageResult<AdminAccessPass>> {
  const search = new URLSearchParams();
  if (query.status) search.set('status', query.status);
  if (query.page) search.set('page', String(query.page));
  const response = await request<unknown>(`/admin/access-passes?${search}`);
  return response as PageResult<AdminAccessPass>;
}

export async function getAdminAccessPass(accessPassId: string): Promise<AdminAccessPass> {
  return await request<AdminAccessPass>(`/admin/access-passes/${encodeURIComponent(accessPassId)}`);
}

export async function suspendAdminAccessPass(accessPassId: string, reason: string): Promise<void> {
  await request(`/admin/access-passes/${encodeURIComponent(accessPassId)}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function revokeAdminAccessPass(accessPassId: string, reason: string): Promise<void> {
  await request(`/admin/access-passes/${encodeURIComponent(accessPassId)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function resetAdminDeviceBinding(accessPassId: string, reason: string): Promise<void> {
  await request(`/admin/access-passes/${encodeURIComponent(accessPassId)}/reset-device`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function retryAdminAccessJob(jobId: string): Promise<void> {
  await request(`/admin/access-jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST' });
}

export interface AdminSessionStats {
  activeSessions: number;
  pausedSessions: number;
  expiredPasses: number;
  reconciliationRequired: number;
  accountingEvents: number;
  remainingSecondsTotal: number;
  simulationMode: boolean;
}

export async function getAdminSessionStats(): Promise<AdminSessionStats> {
  return await request<AdminSessionStats>('/sessions/timer/stats');
}

export async function getAdminTimerSessions(): Promise<Array<Record<string, unknown>>> {
  return await request<Array<Record<string, unknown>>>('/sessions/timer');
}

export async function getAdminAccessJobs(query: {
  status?: string;
  page?: number;
}): Promise<PageResult<Record<string, unknown>>> {
  const search = new URLSearchParams();
  if (query.status) search.set('status', query.status);
  if (query.page) search.set('page', String(query.page));
  return await request<PageResult<Record<string, unknown>>>(`/admin/access-jobs?${search}`);
}

export interface PortalAdminConfiguration {
  networkName: string;
  networkId: string | null;
  routerId: string | null;
  publicPortalUrl: string | null;
  ssid: string | null;
  walledGardenHosts: string[];
  simulationMode: true;
  returnOrigins: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export async function getPortalAdminConfiguration(): Promise<PortalAdminConfiguration> {
  const response = await request<unknown>('/portal/admin-config');
  if (
    !isRecord(response) ||
    typeof response.networkName !== 'string' ||
    !isNullableString(response.networkId) ||
    !isNullableString(response.routerId) ||
    !isNullableString(response.publicPortalUrl) ||
    !isNullableString(response.ssid) ||
    !isStringArray(response.walledGardenHosts) ||
    response.simulationMode !== true ||
    !isStringArray(response.returnOrigins)
  ) {
    throw new ApiError('La configuration du portail renvoyée par le serveur est invalide.', 500);
  }
  return {
    networkName: response.networkName,
    networkId: response.networkId,
    routerId: response.routerId,
    publicPortalUrl: response.publicPortalUrl,
    ssid: response.ssid,
    walledGardenHosts: response.walledGardenHosts,
    simulationMode: true,
    returnOrigins: response.returnOrigins,
  };
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: 'include',
  });
  if (response.status === 401 && retry && path !== '/auth/refresh') {
    if (await renewAccessToken()) return request<T>(path, init, false);
  }
  return decodeResponse<T>(response);
}
