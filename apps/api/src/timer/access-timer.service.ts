import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  AccessPassStatus,
  AccessSessionStatus,
  AccessTimeMovementType,
  Prisma,
  PurchaseStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface AccountingEventInput {
  eventId: string;
  accessPassId: string;
  routerId: string;
  radiusSessionId: string;
  trustedDeviceIdentifier: string;
  reportedSessionSeconds: number;
  eventAt?: Date;
  source?: 'SIMULATION' | 'RADIUS';
}

@Injectable()
export class AccessTimerService implements OnModuleDestroy {
  private readonly reconcileTimer: NodeJS.Timeout;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    this.reconcileTimer = setInterval(() => { void this.reconcileOrphans(); }, 60_000);
    this.reconcileTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.reconcileTimer);
  }

  async startSession(input: AccountingEventInput) {
    if (!Number.isSafeInteger(input.reportedSessionSeconds) || input.reportedSessionSeconds < 0) {
      throw new ConflictException('Durée comptable invalide.');
    }
    const eventAt = input.eventAt ?? new Date();
    return this.prisma.$transaction(async (transaction) => {
      const duplicate = await transaction.sessionEvent.findUnique({
        where: { source_externalEventId: { source: input.source ?? 'SIMULATION', externalEventId: input.eventId } },
      });
      if (duplicate) return this.getSessionSnapshot(transaction, input.accessPassId);

      const pass = await transaction.accessPass.findUnique({
        where: { id: input.accessPassId },
        include: { deviceBinding: true, purchase: true },
      });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      if (pass.purchase.status !== PurchaseStatus.PAID) throw new ConflictException('Le paiement n’est pas confirmé.');
      if (pass.status === AccessPassStatus.REVOKED || pass.status === AccessPassStatus.EXPIRED) {
        throw new ConflictException('Cet accès ne peut pas ouvrir une session.');
      }
      if (pass.remainingSeconds <= 0) throw new ConflictException('Le temps acheté est épuisé.');
      if (pass.validUntil && pass.validUntil <= eventAt) throw new ConflictException('La validité calendaire est expirée.');
      if (!pass.deviceBinding || pass.deviceBinding.status !== 'ACTIVE') {
        throw new ConflictException('Aucun appareil associé à cet accès.');
      }
      const deviceHash = createHash('sha256').update(input.trustedDeviceIdentifier).digest('hex');
      if (pass.deviceBinding.trustedDeviceIdentifier &&
        pass.deviceBinding.trustedDeviceIdentifier !== deviceHash) {
        throw new ConflictException('L’appareil ne correspond pas à celui associé.');
      }

      const existing = await transaction.accessSession.findFirst({
        where: {
          accessPassId: pass.id,
          status: AccessSessionStatus.OPEN,
          ...(input.routerId ? { routerId: input.routerId } : {}),
          ...(input.radiusSessionId ? { radiusSessionId: input.radiusSessionId } : {}),
        },
      });
      if (existing) return this.getSessionSnapshot(transaction, pass.id);

      const session = await transaction.accessSession.create({
        data: {
          accessPassId: pass.id,
          sessionId: randomUUID(),
          routerId: input.routerId,
          radiusSessionId: input.radiusSessionId,
          connectedAt: eventAt,
          lastAccountingAt: eventAt,
          lastReportedSessionSeconds: input.reportedSessionSeconds,
          status: AccessSessionStatus.OPEN,
        },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: { status: AccessPassStatus.ACTIVE, activatedAt: pass.activatedAt ?? eventAt },
      });
      await transaction.accessEvent.create({
        data: {
          accessPassId: pass.id,
          eventType: 'NETWORK_SESSION_STARTED',
          previousStatus: pass.status,
          newStatus: AccessPassStatus.ACTIVE,
          source: input.source ?? 'SIMULATION',
          idempotencyKey: `network-start:${pass.id}:${input.eventId}`,
          details: { routerId: input.routerId, radiusSessionId: input.radiusSessionId },
        },
      });
      await transaction.sessionEvent.create({
        data: {
          accessPassId: pass.id,
          sessionId: session.id,
          source: input.source ?? 'SIMULATION',
          externalEventId: input.eventId,
          type: 'ACCOUNTING_START',
          details: { routerId: input.routerId, radiusSessionId: input.radiusSessionId },
        },
      });
      return this.getSessionSnapshot(transaction, pass.id);
    });
  }

  async consumeTime(input: AccountingEventInput) {
    const eventAt = input.eventAt ?? new Date();
    return this.prisma.$transaction(async (transaction) => {
      const ledgerDuplicate = await transaction.accessTimeLedger.findUnique({
        where: { eventId: input.eventId },
      });
      if (ledgerDuplicate) return this.getSessionSnapshot(transaction, input.accessPassId);

      const pass = await transaction.accessPass.findUnique({
        where: { id: input.accessPassId },
        include: { purchase: true },
      });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      const session = await transaction.accessSession.findFirst({
        where: {
          accessPassId: pass.id,
          status: AccessSessionStatus.OPEN,
          ...(input.radiusSessionId ? { radiusSessionId: input.radiusSessionId } : {}),
        },
        orderBy: { connectedAt: 'desc' },
      });
      if (!session) throw new ConflictException('Session réseau active introuvable.');

      if (input.reportedSessionSeconds < session.lastReportedSessionSeconds) {
        await transaction.accessSession.update({
          where: { id: session.id },
          data: {
            reconciliationRequired: true,
            reconciliationReason: 'ACCOUNTING_COUNTER_RESET',
            lastAccountingAt: eventAt,
          },
        });
        throw new ConflictException('Compteur comptable incohérent.');
      }
      const delta = input.reportedSessionSeconds - session.lastReportedSessionSeconds;
      if (delta === 0) {
        await transaction.accessSession.update({
          where: { id: session.id },
          data: { lastAccountingAt: eventAt },
        });
        return this.getSessionSnapshot(transaction, pass.id);
      }
      const remainingBefore = pass.remainingSeconds;
      const remainingAfter = Math.max(0, remainingBefore - delta);
      await transaction.accessSession.update({
        where: { id: session.id },
        data: {
          lastReportedSessionSeconds: input.reportedSessionSeconds,
          lastAccountingAt: eventAt,
          consumedSeconds: { increment: delta },
        },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: {
          remainingSeconds: remainingAfter,
          status: remainingAfter === 0 ? AccessPassStatus.EXPIRED : pass.status,
          ...(remainingAfter === 0 ? { expiresAt: eventAt } : {}),
        },
      });
      await transaction.accessTimeLedger.create({
        data: {
          accessPassId: pass.id,
          sessionId: session.id,
          eventId: input.eventId,
          movementType: remainingAfter === 0
            ? AccessTimeMovementType.EXPIRATION
            : AccessTimeMovementType.SESSION_CONSUMPTION,
          secondsConsumed: delta,
          remainingBeforeSeconds: remainingBefore,
          remainingAfterSeconds: remainingAfter,
          eventTimestamp: eventAt,
        },
      });
      await transaction.sessionEvent.create({
        data: {
          accessPassId: pass.id,
          sessionId: session.id,
          source: input.source ?? 'SIMULATION',
          externalEventId: input.eventId,
          type: 'ACCOUNTING_INTERIM',
          details: { reportedSessionSeconds: input.reportedSessionSeconds, delta },
        },
      });
      if (remainingAfter === 0) {
        await transaction.accessSession.update({
          where: { id: session.id },
          data: { status: AccessSessionStatus.CLOSED, disconnectedAt: eventAt },
        });
        await transaction.accessEvent.create({
          data: {
            accessPassId: pass.id,
            eventType: 'ACCESS_EXPIRED',
            previousStatus: pass.status,
            newStatus: AccessPassStatus.EXPIRED,
            source: input.source ?? 'SIMULATION',
            idempotencyKey: `access-expired:${pass.id}:${input.eventId}`,
          },
        });
      }
      return this.getSessionSnapshot(transaction, pass.id);
    });
  }

  async pauseSession(input: AccountingEventInput) {
    const eventAt = input.eventAt ?? new Date();
    return this.prisma.$transaction(async (transaction) => {
      const duplicate = await transaction.sessionEvent.findUnique({
        where: { source_externalEventId: { source: input.source ?? 'SIMULATION', externalEventId: input.eventId } },
      });
      if (duplicate) return this.getSessionSnapshot(transaction, input.accessPassId);
      const pass = await transaction.accessPass.findUnique({
        where: { id: input.accessPassId },
      });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      const session = await transaction.accessSession.findFirst({
        where: { accessPassId: pass.id, status: AccessSessionStatus.OPEN },
        orderBy: { connectedAt: 'desc' },
      });
      if (!session) throw new ConflictException('Aucune session active à suspendre.');

      if (input.reportedSessionSeconds < session.lastReportedSessionSeconds) {
        throw new ConflictException('Compteur comptable incohérent.');
      }

      const delta = input.reportedSessionSeconds - session.lastReportedSessionSeconds;
      const remainingBefore = pass.remainingSeconds;
      const remainingAfter = Math.max(0, remainingBefore - delta);
      await transaction.accessSession.update({
        where: { id: session.id },
        data: {
          status: AccessSessionStatus.CLOSED,
          disconnectedAt: eventAt,
          consumedSeconds: session.consumedSeconds + delta,
          lastAccountingAt: eventAt,
          lastReportedSessionSeconds: input.reportedSessionSeconds,
        },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: {
          remainingSeconds: remainingAfter,
          status: remainingAfter === 0 ? AccessPassStatus.EXPIRED : AccessPassStatus.PAUSED,
          ...(remainingAfter === 0 ? { expiresAt: eventAt } : {}),
        },
      });
      if (delta > 0) {
        await transaction.accessTimeLedger.create({
          data: {
            accessPassId: pass.id,
            sessionId: session.id,
            eventId: input.eventId,
            movementType: remainingAfter === 0
              ? AccessTimeMovementType.EXPIRATION
              : AccessTimeMovementType.SESSION_CONSUMPTION,
            secondsConsumed: delta,
            remainingBeforeSeconds: remainingBefore,
            remainingAfterSeconds: remainingAfter,
            eventTimestamp: eventAt,
          },
        });
      }
      await transaction.sessionEvent.create({
        data: {
          accessPassId: pass.id,
          sessionId: session.id,
          source: input.source ?? 'SIMULATION',
          externalEventId: input.eventId,
          type: 'ACCOUNTING_STOP',
          details: { reportedSessionSeconds: input.reportedSessionSeconds, delta },
        },
      });
      await transaction.accessEvent.create({
        data: {
          accessPassId: pass.id,
          eventType: remainingAfter === 0 ? 'ACCESS_EXPIRED' : 'ACCESS_PAUSED',
          previousStatus: pass.status,
          newStatus: remainingAfter === 0 ? AccessPassStatus.EXPIRED : AccessPassStatus.PAUSED,
          source: input.source ?? 'SIMULATION',
          idempotencyKey: `network-pause:${pass.id}:${input.eventId}`,
        },
      });
      return this.getSessionSnapshot(transaction, pass.id);
    });
  }

  async resumeSession(input: AccountingEventInput) {
    return this.startSession({ ...input, source: input.source ?? 'SIMULATION' });
  }

  async reconcileSession(accessPassId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findUnique({ where: { id: accessPassId } });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      await transaction.accessSession.updateMany({
        where: { accessPassId, status: AccessSessionStatus.OPEN },
        data: { reconciliationRequired: true, reconciliationReason: 'MISSING_ACCOUNTING_STOP' },
      });
      await transaction.accessEvent.create({
        data: {
          accessPassId,
          eventType: 'SESSION_RECONCILIATION_REQUIRED',
          previousStatus: pass.status,
          newStatus: pass.status,
          source: 'SYSTEM',
          idempotencyKey: `reconcile:${accessPassId}:${new Date().toISOString().slice(0, 16)}`,
        },
      });
      return { reconciliationRequired: true };
    });
  }

  async reconcileOrphans() {
    const cutoff = new Date(Date.now() - 5 * 60 * 1000);
    const sessions = await this.prisma.accessSession.findMany({
      where: {
        status: AccessSessionStatus.OPEN,
        lastAccountingAt: { lt: cutoff },
      },
      take: 100,
      select: { accessPassId: true },
    });
    const ids = [...new Set(sessions.map((session) => session.accessPassId))];
    for (const id of ids) await this.reconcileSession(id);
  }

  async getRemainingTime(accessPassId: string, customerId?: string) {
    const pass = await this.prisma.accessPass.findFirst({
      where: customerId
        ? { id: accessPassId, purchase: { customerId } }
        : { id: accessPassId },
      include: {
        sessions: { orderBy: { connectedAt: 'desc' }, take: 1 },
        deviceBinding: { select: { status: true } },
      },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    const active = pass.sessions.find((session) => session.status === AccessSessionStatus.OPEN);
    const remaining = pass.remainingSeconds;
    return {
      accessPassId: pass.id,
      status: remaining === 0 ? AccessPassStatus.EXPIRED : pass.status,
      initialSeconds: pass.initialSeconds,
      remainingSeconds: remaining,
      remainingSecondsAt: new Date().toISOString(),
      activatedAt: pass.activatedAt?.toISOString() ?? null,
      expiresAt: pass.expiresAt?.toISOString() ?? null,
      validUntil: pass.validUntil?.toISOString() ?? null,
      activeSessionStartedAt: active?.connectedAt.toISOString() ?? null,
      deviceBindingStatus: pass.deviceBinding?.status ?? null,
      simulationMode: true,
    };
  }

  private async getSessionSnapshot(transaction: Prisma.TransactionClient, accessPassId: string) {
    const pass = await transaction.accessPass.findUnique({
      where: { id: accessPassId },
      include: { sessions: { orderBy: { connectedAt: 'desc' }, take: 1 } },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    const session = pass.sessions[0] ?? null;
    return {
      accessPassId: pass.id,
      status: pass.status,
      initialSeconds: pass.initialSeconds,
      remainingSeconds: pass.remainingSeconds,
      remainingSecondsAt: new Date().toISOString(),
      activeSessionStartedAt: session?.status === AccessSessionStatus.OPEN
        ? session.connectedAt.toISOString()
        : null,
      simulationMode: true,
    };
  }

  async getAdminSessionStats() {
    const [activeSessions, pausedSessions, expiredPasses, reconciliationRequired, accountingEvents] =
      await Promise.all([
        this.prisma.accessSession.count({ where: { status: AccessSessionStatus.OPEN } }),
        this.prisma.accessPass.count({ where: { status: AccessPassStatus.PAUSED } }),
        this.prisma.accessPass.count({ where: { status: AccessPassStatus.EXPIRED } }),
        this.prisma.accessSession.count({ where: { reconciliationRequired: true } }),
        this.prisma.sessionEvent.count({ where: { type: { in: ['ACCOUNTING_START', 'ACCOUNTING_INTERIM', 'ACCOUNTING_STOP'] } } }),
      ]);
    const activePasses = await this.prisma.accessPass.aggregate({
      where: { status: { in: [AccessPassStatus.ACTIVE, AccessPassStatus.PAUSED] } },
      _sum: { remainingSeconds: true },
    });
    return {
      activeSessions,
      pausedSessions,
      expiredPasses,
      reconciliationRequired,
      accountingEvents,
      remainingSecondsTotal: activePasses._sum.remainingSeconds ?? 0,
      simulationMode: true,
    };
  }

  async listAdminSessions() {
    const sessions = await this.prisma.accessSession.findMany({
      orderBy: { connectedAt: 'desc' },
      take: 100,
      include: {
        accessPass: {
          select: {
            id: true,
            remainingSeconds: true,
            status: true,
            purchase: {
              select: { planNameSnapshot: true, customer: { select: { id: true, phone: true } } },
            },
          },
        },
      },
    });
    return sessions.map((session) => ({
      id: session.id,
      accessPassId: session.accessPassId,
      sessionId: session.sessionId,
      routerId: session.routerId,
      radiusSessionId: session.radiusSessionId,
      startedAt: session.connectedAt,
      endedAt: session.disconnectedAt,
      lastAccountingAt: session.lastAccountingAt,
      lastReportedSessionSeconds: session.lastReportedSessionSeconds,
      consumedSeconds: session.consumedSeconds,
      remainingSeconds: session.accessPass.remainingSeconds,
      status: session.status,
      reconciliationRequired: session.reconciliationRequired,
      planName: session.accessPass.purchase.planNameSnapshot,
      customerId: session.accessPass.purchase.customer.id,
      accessStatus: session.accessPass.status,
      simulationMode: true,
    }));
  }

  async adminAdjustment(accessPassId: string, seconds: number, reason: string, adminId: string) {
    if (!Number.isSafeInteger(seconds) || seconds === 0) throw new ConflictException('Ajustement invalide.');
    if (reason.trim().length < 3) throw new ConflictException('Justification requise.');
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findUnique({ where: { id: accessPassId } });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      const before = pass.remainingSeconds;
      const after = Math.max(0, before + seconds);
      await transaction.accessPass.update({
        where: { id: accessPassId },
        data: {
          remainingSeconds: after,
          status: after === 0 ? AccessPassStatus.EXPIRED : pass.status,
          ...(after === 0 ? { expiresAt: new Date() } : {}),
        },
      });
      await transaction.accessTimeLedger.create({
        data: {
          accessPassId,
          eventId: `admin-adjustment:${randomUUID()}`,
          movementType: AccessTimeMovementType.ADMIN_ADJUSTMENT,
          secondsConsumed: seconds < 0 ? Math.min(before, -seconds) : 0,
          remainingBeforeSeconds: before,
          remainingAfterSeconds: after,
          eventTimestamp: new Date(),
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'ACCESS_TIME_ADJUSTED',
          resource: 'AccessPass',
          resourceId: accessPassId,
          details: { beforeSeconds: before, afterSeconds: after, secondsAdjustment: seconds, reason: reason.trim() },
        },
      });
      return { beforeSeconds: before, afterSeconds: after };
    });
  }
}
