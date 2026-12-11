import type { AccessPassSnapshot, ValidityStartRule } from '@wifi/shared';
import { apiUrl } from '../api-base';

export interface PublicPlan {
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
  featured: boolean;
  conditions: string | null;
}

export interface PortalPublicConfiguration {
  networkName: string;
  networkId: string | null;
  publicPortalUrl: string | null;
  simulationMode: true;
  networkAvailability: 'UNKNOWN';
}

export interface PortalRedirectInput {
  networkId?: string;
  routerId?: string;
  clientIp?: string;
  sessionId?: string;
  deviceId?: string;
  returnUrl?: string;
}

export interface PortalRedirectContext {
  simulationMode: true;
  trusted: false;
  networkName: string;
  networkId: string | null;
  networkIdMatchesConfiguration: boolean;
  routerId: string | null;
  routerIdMatchesConfiguration: boolean;
  clientIp: string | null;
  sessionId: string | null;
  deviceIdentifierReceived: boolean;
  returnUrlValidated: string | null;
}

export class PortalApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'PortalApiError';
  }
}

const REQUEST_TIMEOUT_MS = 8_000;
const accessStatuses: readonly AccessPassSnapshot['status'][] = [
  'READY',
  'ACTIVE',
  'PAUSED',
  'EXPIRED',
  'REVOKED',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAccessStatus(value: unknown): value is AccessPassSnapshot['status'] {
  return typeof value === 'string' && accessStatuses.some((status) => status === value);
}

function isDateOrNull(value: unknown): value is string | null {
  return value === null ||
    (typeof value === 'string' && Number.isFinite(Date.parse(value)));
}

function parsePlan(value: unknown): PublicPlan {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    !(typeof value.shortDescription === 'string' || value.shortDescription === null) ||
    !(typeof value.description === 'string' || value.description === null) ||
    !(typeof value.icon === 'string' || value.icon === null) ||
    typeof value.price !== 'number' ||
    !Number.isSafeInteger(value.price) ||
    Number(value.price) <= 0 ||
    value.currency !== 'XOF' ||
    typeof value.durationSeconds !== 'number' ||
    !Number.isSafeInteger(value.durationSeconds) ||
    Number(value.durationSeconds) <= 0 ||
    !(
      value.validitySeconds === null ||
      (
        typeof value.validitySeconds === 'number' &&
        Number.isSafeInteger(value.validitySeconds) &&
        Number(value.validitySeconds) > 0
      )
    ) ||
    (value.validityStartRule !== 'PAYMENT_CONFIRMED' &&
      value.validityStartRule !== 'FIRST_CONNECTION') ||
    typeof value.featured !== 'boolean' ||
    !(typeof value.conditions === 'string' || value.conditions === null)
  ) {
    throw new PortalApiError('Le serveur a renvoyé un forfait invalide.');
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
    validitySeconds:
      value.validitySeconds === null ? null : Number(value.validitySeconds),
    validityStartRule: value.validityStartRule,
    featured: value.featured,
    conditions: value.conditions,
  };
}

function parseAccessSnapshot(value: unknown): AccessPassSnapshot {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !isAccessStatus(value.status) ||
    typeof value.initialSeconds !== 'number' ||
    !Number.isSafeInteger(value.initialSeconds) ||
    Number(value.initialSeconds) < 0 ||
    typeof value.remainingSeconds !== 'number' ||
    !Number.isSafeInteger(value.remainingSeconds) ||
    Number(value.remainingSeconds) < 0 ||
    !isDateOrNull(value.remainingSecondsAt) ||
    value.remainingSecondsAt === null ||
    !isDateOrNull(value.activatedAt) ||
    !isDateOrNull(value.sessionStartedAt) ||
    !(
      value.deviceBindingStatus === null ||
      value.deviceBindingStatus === 'ACTIVE' ||
      value.deviceBindingStatus === 'REVOKED'
    ) ||
    !isDateOrNull(value.expiresAt)
  ) {
    throw new PortalApiError('Le serveur a renvoyé un état d’accès invalide.');
  }

  return {
    id: value.id,
    status: value.status,
    initialSeconds: value.initialSeconds,
    remainingSeconds: value.remainingSeconds,
    remainingSecondsAt: value.remainingSecondsAt,
    activatedAt: value.activatedAt,
    sessionStartedAt: value.sessionStartedAt,
    deviceBindingStatus: value.deviceBindingStatus,
    expiresAt: value.expiresAt,
  };
}

async function getJson(path: string): Promise<unknown> {
  return requestJson(path);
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
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new PortalApiError('Le serveur met trop de temps à répondre. Réessayez.');
      }
      throw new PortalApiError('Impossible de joindre le serveur. Vérifiez votre connexion.');
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new PortalApiError('Le serveur a renvoyé une réponse illisible.', response.status);
    }
    if (!response.ok) {
      const message =
        isRecord(body) && typeof body.message === 'string'
          ? body.message
          : 'La demande n’a pas abouti. Réessayez.';
      throw new PortalApiError(message, response.status);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPublicPlans(): Promise<PublicPlan[]> {
  const response = await getJson('/plans');
  if (!Array.isArray(response)) {
    throw new PortalApiError('La liste des forfaits renvoyée par le serveur est invalide.');
  }
  return response.map(parsePlan);
}

export async function getPublicPlan(planId: string): Promise<PublicPlan> {
  return parsePlan(await getJson(`/plans/${encodeURIComponent(planId)}`));
}

export async function getAccessSnapshot(accessPassId: string): Promise<AccessPassSnapshot> {
  const response = await getJson(`/simulation/access/${encodeURIComponent(accessPassId)}`);
  return parseAccessSnapshot(response);
}

export async function getPortalConfiguration(): Promise<PortalPublicConfiguration> {
  const response = await getJson('/portal/config');
  if (
    !isRecord(response) ||
    typeof response.networkName !== 'string' ||
    !(response.networkId === null || typeof response.networkId === 'string') ||
    !(response.publicPortalUrl === null || typeof response.publicPortalUrl === 'string') ||
    response.simulationMode !== true ||
    response.networkAvailability !== 'UNKNOWN'
  ) {
    throw new PortalApiError('La configuration du portail renvoyée par le serveur est invalide.');
  }
  return {
    networkName: response.networkName,
    networkId: response.networkId,
    publicPortalUrl: response.publicPortalUrl,
    simulationMode: true,
    networkAvailability: 'UNKNOWN',
  };
}

export async function submitPortalContext(
  context: PortalRedirectInput,
): Promise<PortalRedirectContext> {
  const response = await requestJson('/portal/context', {
    method: 'POST',
    body: JSON.stringify(context),
  });
  if (
    !isRecord(response) ||
    response.simulationMode !== true ||
    response.trusted !== false ||
    typeof response.networkName !== 'string' ||
    !(response.networkId === null || typeof response.networkId === 'string') ||
    typeof response.networkIdMatchesConfiguration !== 'boolean' ||
    !(response.routerId === null || typeof response.routerId === 'string') ||
    typeof response.routerIdMatchesConfiguration !== 'boolean' ||
    !(response.clientIp === null || typeof response.clientIp === 'string') ||
    !(response.sessionId === null || typeof response.sessionId === 'string') ||
    typeof response.deviceIdentifierReceived !== 'boolean' ||
    !(response.returnUrlValidated === null || typeof response.returnUrlValidated === 'string')
  ) {
    throw new PortalApiError('Le contexte de redirection renvoyé par le serveur est invalide.');
  }
  return {
    simulationMode: true,
    trusted: false,
    networkName: response.networkName,
    networkId: response.networkId,
    networkIdMatchesConfiguration: response.networkIdMatchesConfiguration,
    routerId: response.routerId,
    routerIdMatchesConfiguration: response.routerIdMatchesConfiguration,
    clientIp: response.clientIp,
    sessionId: response.sessionId,
    deviceIdentifierReceived: response.deviceIdentifierReceived,
    returnUrlValidated: response.returnUrlValidated,
  };
}
