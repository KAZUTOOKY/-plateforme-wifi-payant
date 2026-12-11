export const AccessPassStatus = {
  READY: 'READY',
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED',
} as const;

export type AccessPassStatus =
  (typeof AccessPassStatus)[keyof typeof AccessPassStatus];

export const PaymentStatus = {
  INITIALIZED: 'INITIALIZED',
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  UNKNOWN: 'UNKNOWN',
} as const;

export type PaymentStatus =
  (typeof PaymentStatus)[keyof typeof PaymentStatus];

export type PaymentMethod =
  'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';

export const AdminRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  SUPPORT: 'SUPPORT',
} as const;

export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

export const PlanStatus = {
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  ARCHIVED: 'ARCHIVED',
} as const;

export type PlanStatus = (typeof PlanStatus)[keyof typeof PlanStatus];

export const ValidityStartRule = {
  PAYMENT_CONFIRMED: 'PAYMENT_CONFIRMED',
  FIRST_CONNECTION: 'FIRST_CONNECTION',
} as const;

export type ValidityStartRule =
  (typeof ValidityStartRule)[keyof typeof ValidityStartRule];

export interface DashboardStats {
  customers: number;
  plans: number;
  activeSessions: number;
  pausedPasses: number;
  expiredPasses: number;
  simulationMode: true;
}

export interface AccessPassSnapshot {
  id: string;
  status: AccessPassStatus;
  initialSeconds: number;
  remainingSeconds: number;
  remainingSecondsAt: string;
  activatedAt: string | null;
  sessionStartedAt: string | null;
  deviceBindingStatus: 'ACTIVE' | 'REVOKED' | null;
  expiresAt: string | null;
}
