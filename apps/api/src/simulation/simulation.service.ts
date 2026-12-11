import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccessPassStatus,
  AccessSessionStatus,
  CustomerStatus,
  PlanStatus,
  PaymentProvider,
  PaymentStatus,
  PurchaseStatus,
  Prisma,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateSimulatedPurchaseDto } from './dto/create-simulated-purchase.dto';
import type { SessionEventDto } from './dto/session-event.dto';
import { NETWORK_PROVIDER, type NetworkProvider } from '../network/network-provider';

const SIMULATION_SOURCE = 'SIMULATION';

export function calculateRemainingSeconds(
  storedRemaining: number,
  connectedAt: Date,
  now: Date,
): number {
  const elapsed = Math.max(0, Math.floor((now.getTime() - connectedAt.getTime()) / 1000));
  return Math.max(0, storedRemaining - elapsed);
}

@Injectable()
export class SimulationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NETWORK_PROVIDER) private readonly network: NetworkProvider,
  ) {}

  async createPurchase(input: CreateSimulatedPurchaseDto) {
    this.assertSimulationEnabled();
    const identifier = input.customerIdentifier.trim();
    if (!identifier) throw new ConflictException('Identifiant client invalide.');

    return this.prisma.$transaction(async (transaction) => {
      const plan = await transaction.plan.findUnique({
        where: { id: input.planId },
      });
      if (!plan || plan.status !== PlanStatus.ACTIVE) throw new NotFoundException('Forfait indisponible.');

      const customer = await transaction.customer.upsert({
        where: { identifier },
        create: { identifier, status: CustomerStatus.ACTIVE },
        update: {},
      });
      const purchase = await transaction.purchase.create({
        data: {
          customerId: customer.id,
          planId: plan.id,
          planNameSnapshot: plan.name,
          shortDescriptionSnapshot: plan.shortDescription,
          descriptionSnapshot: plan.description,
          amount: plan.price,
          currency: plan.currency,
          durationSeconds: plan.durationSeconds,
          validitySecondsSnapshot: plan.validitySeconds,
          validityStartRule: plan.validityStartRule,
          conditionsSnapshot: plan.conditions,
          status: PurchaseStatus.PAID,
          paidAt: new Date(),
        },
      });
      await transaction.payment.create({
        data: {
          purchaseId: purchase.id,
          provider: PaymentProvider.SIMULATED,
          paymentMethod: 'ORANGE_MONEY',
          externalReference: `SIM-${randomUUID()}`,
          merchantTransactionReference: `SIM-${randomUUID()}`,
          idempotencyKey: `simulation:${randomUUID()}`,
          amount: plan.price,
          currency: plan.currency,
          status: PaymentStatus.CONFIRMED,
          confirmedAt: new Date(),
        },
      });
      const accessPass = await transaction.accessPass.create({
        data: {
          purchaseId: purchase.id,
          initialSeconds: plan.durationSeconds,
          remainingSeconds: plan.durationSeconds,
          status: AccessPassStatus.READY,
          validUntil: plan.validitySeconds === null ||
            plan.validityStartRule === 'FIRST_CONNECTION'
            ? null
            : new Date(purchase.createdAt.getTime() + plan.validitySeconds * 1000),
        },
      });
      await transaction.accessEvent.create({
        data: {
          accessPassId: accessPass.id,
          eventType: 'ACCESS_READY',
          previousStatus: null,
          newStatus: AccessPassStatus.READY,
          source: 'SIMULATION',
          idempotencyKey: `access-ready:${accessPass.id}`,
          details: { simulated: true, paymentId: null },
        },
      });
      await transaction.auditLog.create({
        data: {
          action: 'SIMULATED_PURCHASE_CREATED',
          resource: 'Purchase',
          resourceId: purchase.id,
          details: {
            simulated: true,
            paymentProvider: PaymentProvider.SIMULATED,
            accessPassId: accessPass.id,
          },
        },
      });
      return {
        purchaseId: purchase.id,
        accessPassId: accessPass.id,
        paymentStatus: PaymentStatus.CONFIRMED,
        accessPassStatus: accessPass.status,
        simulationMode: true as const,
      };
    });
  }

  async connect(accessPassId: string, input: SessionEventDto) {
    this.assertSimulationEnabled();
    const snapshot = await this.prisma.$transaction(async (transaction) => {
      const pass = await this.lockAndGetPass(transaction, accessPassId);
      const now = new Date();
      const duplicate = await transaction.sessionEvent.findUnique({
        where: {
          source_externalEventId: {
            source: SIMULATION_SOURCE,
            externalEventId: input.eventId,
          },
        },
      });
      if (duplicate) {
        if (duplicate.accessPassId !== accessPassId) {
          throw new ConflictException('Identifiant d’événement déjà utilisé.');
        }
        return this.snapshot(transaction, pass.id, now);
      }

      if (
        pass.status === AccessPassStatus.EXPIRED ||
        pass.status === AccessPassStatus.REVOKED
      ) {
        throw new ConflictException('Ce forfait ne peut pas être activé.');
      }
      if (
        pass.validUntil === null &&
        pass.purchase.validitySecondsSnapshot !== null &&
        pass.purchase.validityStartRule === 'FIRST_CONNECTION'
      ) {
        pass.validUntil = new Date(
          now.getTime() + pass.purchase.validitySecondsSnapshot * 1000,
        );
        await transaction.accessPass.update({
          where: { id: pass.id },
          data: { validUntil: pass.validUntil },
        });
      }
      if (pass.validUntil && pass.validUntil <= now) {
        return this.snapshot(transaction, pass.id, now);
      }
      if (pass.status === AccessPassStatus.ACTIVE) {
        throw new ConflictException('Un appareil utilise déjà ce forfait.');
      }
      if (pass.remainingSeconds <= 0) {
        await transaction.accessPass.update({
          where: { id: pass.id },
          data: {
            remainingSeconds: 0,
            status: AccessPassStatus.EXPIRED,
            expiresAt: now,
          },
        });
        await this.recordEvent(transaction, pass.id, null, input.eventId, 'EXPIRED');
        return this.snapshot(transaction, pass.id, now);
      }

      const deviceIdentifier = this.digestDeviceToken(input.deviceToken);
      const binding = await transaction.deviceBinding.findUnique({
        where: { accessPassId: pass.id },
      });
      if (binding && binding.deviceIdentifier !== deviceIdentifier) {
        throw new ConflictException('Ce forfait est déjà associé à un autre appareil.');
      }
      if (!binding) {
        await transaction.deviceBinding.create({
          data: {
            accessPassId: pass.id,
            deviceIdentifier,
            lastUsedAt: now,
          },
        });
      } else {
        await transaction.deviceBinding.update({
          where: { id: binding.id },
          data: { lastUsedAt: now },
        });
      }

      const session = await transaction.accessSession.create({
        data: {
          accessPassId: pass.id,
          sessionId: randomUUID(),
          connectedAt: now,
        },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: {
          status: AccessPassStatus.ACTIVE,
          activatedAt: pass.activatedAt ?? now,
        },
      });
      await this.recordEvent(
        transaction,
        pass.id,
        session.id,
        input.eventId,
        'CONNECTED',
      );
      return this.snapshot(transaction, pass.id, now);
    });

    return {
      ...snapshot,
      networkAuthorization: await this.network.authorize(accessPassId),
    };
  }

  async disconnect(accessPassId: string, input: SessionEventDto) {
    this.assertSimulationEnabled();
    const snapshot = await this.prisma.$transaction(async (transaction) => {
      const pass = await this.lockAndGetPass(transaction, accessPassId);
      const now = new Date();
      const duplicate = await transaction.sessionEvent.findUnique({
        where: {
          source_externalEventId: {
            source: SIMULATION_SOURCE,
            externalEventId: input.eventId,
          },
        },
      });
      if (duplicate) {
        if (duplicate.accessPassId !== accessPassId) {
          throw new ConflictException('Identifiant d’événement déjà utilisé.');
        }
        return this.snapshot(transaction, pass.id, now);
      }

      const session = await transaction.accessSession.findFirst({
        where: {
          accessPassId: pass.id,
          status: AccessSessionStatus.OPEN,
        },
      });
      if (!session || pass.status !== AccessPassStatus.ACTIVE) {
        throw new ConflictException('Aucune session active à suspendre.');
      }

      const consumedSeconds = Math.min(
        pass.remainingSeconds,
        Math.max(
          0,
          Math.floor(
            ((pass.validUntil && pass.validUntil < now
              ? pass.validUntil
              : now
            ).getTime() -
              session.connectedAt.getTime()) /
              1000,
          ),
        ),
      );
      const remainingSeconds = Math.max(0, pass.remainingSeconds - consumedSeconds);
      const validityExpired = Boolean(pass.validUntil && pass.validUntil <= now);
      const disconnectedAt = validityExpired ? pass.validUntil ?? now : now;
      const status =
        remainingSeconds === 0 || validityExpired
          ? AccessPassStatus.EXPIRED
          : AccessPassStatus.PAUSED;

      await transaction.accessSession.update({
        where: { id: session.id },
        data: {
          status: AccessSessionStatus.CLOSED,
          disconnectedAt,
          consumedSeconds,
        },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: {
          remainingSeconds,
          status,
          ...(status === AccessPassStatus.EXPIRED
            ? { expiresAt: disconnectedAt }
            : {}),
        },
      });
      if (consumedSeconds > 0) {
        await transaction.accessTimeLedger.create({
          data: {
            accessPassId: pass.id,
            sessionId: session.id,
            eventId: input.eventId,
            movementType: status === AccessPassStatus.EXPIRED
              ? 'EXPIRATION'
              : 'SESSION_CONSUMPTION',
            secondsConsumed: consumedSeconds,
            remainingBeforeSeconds: pass.remainingSeconds,
            remainingAfterSeconds: remainingSeconds,
            eventTimestamp: disconnectedAt,
          },
        });
      }
      await transaction.deviceBinding.updateMany({
        where: { accessPassId: pass.id, status: 'ACTIVE' },
        data: { lastUsedAt: now },
      });
      await this.recordEvent(
        transaction,
        pass.id,
        session.id,
        input.eventId,
        'DISCONNECTED',
      );
      return this.snapshot(transaction, pass.id, now);
    });
    return {
      ...snapshot,
      networkAuthorization: await this.network.suspend(accessPassId),
    };
  }

  async getStatus(accessPassId: string) {
    this.assertSimulationEnabled();
    return this.prisma.$transaction(async (transaction) => {
      const pass = await this.lockAndGetPass(transaction, accessPassId);
      return this.snapshot(transaction, pass.id, new Date());
    });
  }

  async getCustomerAccessSnapshot(customerId: string, accessPassId: string) {
    this.assertSimulationEnabled();
    return this.prisma.$transaction(async (transaction) => {
      const ownedPass = await transaction.accessPass.findFirst({
        where: {
          id: accessPassId,
          purchase: { customerId },
        },
        select: { id: true },
      });
      if (!ownedPass) throw new NotFoundException('Accès introuvable.');
      const pass = await this.lockAndGetPass(transaction, ownedPass.id);
      return this.snapshot(transaction, pass.id, new Date());
    });
  }

  async exhaust(accessPassId: string, eventId: string) {
    this.assertSimulationEnabled();
    const snapshot = await this.prisma.$transaction(async (transaction) => {
      const pass = await this.lockAndGetPass(transaction, accessPassId);
      const now = new Date();
      const duplicate = await transaction.sessionEvent.findUnique({
        where: {
          source_externalEventId: {
            source: SIMULATION_SOURCE,
            externalEventId: eventId,
          },
        },
      });
      if (duplicate) {
        if (duplicate.accessPassId !== accessPassId) {
          throw new ConflictException('Identifiant d’événement déjà utilisé.');
        }
        return this.snapshot(transaction, pass.id, now);
      }
      if (
        pass.status === AccessPassStatus.REVOKED ||
        pass.status === AccessPassStatus.EXPIRED
      ) {
        return this.snapshot(transaction, pass.id, now);
      }

      const session = await transaction.accessSession.findFirst({
        where: { accessPassId: pass.id, status: AccessSessionStatus.OPEN },
      });
      if (session) {
        await transaction.accessSession.update({
          where: { id: session.id },
          data: {
            status: AccessSessionStatus.CLOSED,
            disconnectedAt: now,
            consumedSeconds: pass.remainingSeconds,
          },
        });
      }
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: {
          remainingSeconds: 0,
          status: AccessPassStatus.EXPIRED,
          expiresAt: now,
        },
      });
      await this.recordEvent(
        transaction,
        pass.id,
        session?.id ?? null,
        eventId,
        'EXPIRED',
      );
      return this.snapshot(transaction, pass.id, now);
    });
    return {
      ...snapshot,
      networkAuthorization: await this.network.revoke(accessPassId),
    };
  }

  async revoke(accessPassId: string, adminId: string, reason: string) {
    this.assertSimulationEnabled();
    const result = await this.prisma.$transaction(async (transaction) => {
      const pass = await this.lockAndGetPass(transaction, accessPassId);
      const now = new Date();
      if (
        pass.status === AccessPassStatus.EXPIRED ||
        pass.status === AccessPassStatus.REVOKED
      ) {
        throw new ConflictException('Un accès expiré ou révoqué ne peut pas être modifié.');
      }
      if (pass.validUntil && pass.validUntil <= now) {
        return this.snapshot(transaction, pass.id, now);
      }

      const session = await transaction.accessSession.findFirst({
        where: { accessPassId: pass.id, status: AccessSessionStatus.OPEN },
      });
      if (pass.status === AccessPassStatus.ACTIVE && !session) {
        throw new ConflictException('État de session incohérent.');
      }

      const remainingSeconds = session
        ? calculateRemainingSeconds(pass.remainingSeconds, session.connectedAt, now)
        : pass.remainingSeconds;
      if (session) {
        await transaction.accessSession.update({
          where: { id: session.id },
          data: {
            status: AccessSessionStatus.CLOSED,
            disconnectedAt: now,
            consumedSeconds: pass.remainingSeconds - remainingSeconds,
          },
        });
      }
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: { remainingSeconds, status: AccessPassStatus.REVOKED },
      });
      await transaction.deviceBinding.updateMany({
        where: { accessPassId: pass.id, status: 'ACTIVE' },
        data: { status: 'REVOKED' },
      });
      await this.recordEvent(
        transaction,
        pass.id,
        session?.id ?? null,
        randomUUID(),
        'REVOKED',
        'ADMIN',
      );
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'ACCESS_PASS_REVOKED',
          resource: 'AccessPass',
          resourceId: pass.id,
          details: { reason: reason.trim() },
        },
      });
      return {
        id: pass.id,
        status: AccessPassStatus.REVOKED,
        remainingSeconds,
        remainingSecondsAt: now.toISOString(),
      };
    });
    return result.status === AccessPassStatus.REVOKED
      ? {
          ...result,
          networkAuthorization: await this.network.revoke(accessPassId),
        }
      : result;
  }

  private async snapshot(
    transaction: Prisma.TransactionClient,
    accessPassId: string,
    now: Date,
  ) {
    const pass = await transaction.accessPass.findUnique({
      where: { id: accessPassId },
      include: {
        deviceBinding: { select: { status: true } },
      },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');

    let remainingSeconds = pass.remainingSeconds;
    let status = pass.status;
    let expiresAt = pass.expiresAt;
    const validityExpired = Boolean(pass.validUntil && pass.validUntil <= now);
    const activeSession =
      pass.status === AccessPassStatus.ACTIVE
        ? await transaction.accessSession.findFirst({
            where: {
              accessPassId,
              status: AccessSessionStatus.OPEN,
            },
            orderBy: { connectedAt: 'desc' },
          })
        : null;

    if (activeSession) {
      const effectiveNow = validityExpired ? pass.validUntil ?? now : now;
      remainingSeconds = calculateRemainingSeconds(
        pass.remainingSeconds,
        activeSession.connectedAt,
        effectiveNow,
      );
      if (remainingSeconds === 0 || validityExpired) {
        status = AccessPassStatus.EXPIRED;
        const expiredAt = effectiveNow;
        expiresAt = expiredAt;
        await transaction.accessSession.update({
          where: { id: activeSession.id },
          data: {
            status: AccessSessionStatus.CLOSED,
            disconnectedAt: expiredAt,
            consumedSeconds: pass.remainingSeconds - remainingSeconds,
          },
        });
        await transaction.accessPass.update({
          where: { id: pass.id },
          data: { remainingSeconds, status, expiresAt: expiredAt },
        });
        await this.recordEvent(
          transaction,
          pass.id,
          activeSession.id,
          `expire:${pass.id}`,
          'EXPIRED',
          'TIMER',
        );
      }
    } else if (validityExpired && status !== AccessPassStatus.REVOKED) {
      status = AccessPassStatus.EXPIRED;
      expiresAt = pass.validUntil;
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: { status, expiresAt: pass.validUntil },
      });
      await this.recordEvent(
        transaction,
        pass.id,
        null,
        `expire:${pass.id}`,
        'EXPIRED',
        'TIMER',
      );
    }

    return {
      id: pass.id,
      status,
      initialSeconds: pass.initialSeconds,
      remainingSeconds,
      remainingSecondsAt: now.toISOString(),
      activatedAt: pass.activatedAt?.toISOString() ?? null,
      sessionStartedAt:
        status === AccessPassStatus.ACTIVE
          ? activeSession?.connectedAt.toISOString() ?? null
          : null,
      deviceBindingStatus: pass.deviceBinding?.status ?? null,
      expiresAt: expiresAt?.toISOString() ?? null,
    };
  }

  private async lockAndGetPass(
    transaction: Prisma.TransactionClient,
    accessPassId: string,
  ) {
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "AccessPass" WHERE "id" = ${accessPassId}::uuid FOR UPDATE
    `;
    const pass = await transaction.accessPass.findUnique({
      where: { id: accessPassId },
      include: {
        purchase: {
          select: {
            validitySecondsSnapshot: true,
            validityStartRule: true,
          },
        },
      },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    return pass;
  }

  private recordEvent(
    transaction: Prisma.TransactionClient,
    accessPassId: string,
    sessionId: string | null,
    externalEventId: string,
    type: string,
    source = SIMULATION_SOURCE,
  ) {
    return transaction.sessionEvent.create({
      data: {
        accessPassId,
        sessionId,
        source,
        externalEventId,
        type,
        details: { simulation: true },
      },
    });
  }

  private digestDeviceToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private assertSimulationEnabled(): void {
    if (process.env.NODE_ENV === 'production' || process.env.SIMULATION_MODE !== 'true') {
      throw new ForbiddenException('Les opérations simulées sont désactivées.');
    }
  }
}
