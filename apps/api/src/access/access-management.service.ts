import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  AccessPassStatus,
  AccessProvisioningJobStatus,
  AccessProvisioningOperation,
  DeviceBindingStatus,
  Prisma,
  PurchaseStatus,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACCESS_CONTROL_PROVIDER,
  type AccessControlProvider,
} from './access-control-provider';

interface DetailedAccessPassInput {
  id: string;
  initialSeconds: number;
  remainingSeconds: number;
  status: AccessPassStatus;
  activatedAt: Date | null;
  expiresAt: Date | null;
  revokedAt?: Date | null;
  purchase: {
    id: string;
    planNameSnapshot?: string;
    plan?: { name: string };
    amount: number;
    currency: string;
    createdAt: Date;
    status: PurchaseStatus;
  };
  deviceBinding?: {
    status: DeviceBindingStatus;
    identityType: string;
    trustedDeviceIdentifier: string | null;
    boundAt: Date;
    lastSeenAt: Date | null;
    lastUsedAt: Date | null;
  } | null;
  accessEvents?: Array<{
    id: string;
    eventType: string;
    previousStatus: AccessPassStatus | null;
    newStatus: AccessPassStatus | null;
    source: string;
    createdAt: Date;
  }>;
  provisioningJobs?: Array<{
    id: string;
    operation: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    nextAttemptAt: Date;
    lastErrorCode: string | null;
    createdAt: Date;
  }>;
}

const allowedTransitions: Partial<Record<AccessPassStatus, readonly AccessPassStatus[]>> = {
  READY: ['DEVICE_BINDING_PENDING', 'REVOKED'],
  DEVICE_BINDING_PENDING: ['PENDING_PROVISIONING', 'REVOKED'],
  PENDING_PROVISIONING: ['PROVISIONING', 'PROVISIONING_FAILED', 'REVOKED'],
  PROVISIONING: ['AUTHORIZED', 'PROVISIONING_FAILED', 'REVOKED'],
  AUTHORIZED: ['ACTIVE', 'PAUSED', 'REVOKED'],
  ACTIVE: ['PAUSED', 'EXPIRED', 'REVOKED'],
  PAUSED: ['ACTIVE', 'AUTHORIZED', 'EXPIRED', 'REVOKED'],
  PROVISIONING_FAILED: ['PENDING_PROVISIONING', 'REVOKED'],
  EXPIRED: ['REVOKED'],
};

@Injectable()
export class AccessManagementService implements OnModuleDestroy {
  private readonly pollTimer: NodeJS.Timeout;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ACCESS_CONTROL_PROVIDER) private readonly network: AccessControlProvider,
  ) {
    this.pollTimer = setInterval(() => { void this.processDueJobs(); }, 30_000);
    this.pollTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.pollTimer);
  }

  private assertTransition(previous: AccessPassStatus, next: AccessPassStatus) {
    if (previous === next) return;
    if (!allowedTransitions[previous]?.includes(next)) {
      throw new ConflictException(`Transition d’accès interdite: ${previous} vers ${next}.`);
    }
  }

  private async transition(
    transaction: Prisma.TransactionClient,
    passId: string,
    next: AccessPassStatus,
    eventType: string,
    source: string,
    idempotencyKey: string,
    details?: Prisma.InputJsonValue,
  ) {
    const pass = await transaction.accessPass.findUnique({ where: { id: passId } });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    this.assertTransition(pass.status, next);
    await transaction.accessPass.update({
      where: { id: passId },
      data: {
        status: next,
        ...(next === AccessPassStatus.ACTIVE ? { activatedAt: pass.activatedAt ?? new Date() } : {}),
      },
    });
    await transaction.accessEvent.create({
      data: {
        accessPassId: passId,
        eventType,
        previousStatus: pass.status,
        newStatus: next,
        source,
        idempotencyKey,
        ...(details === undefined ? {} : { details }),
      },
    });
  }

  async bindDevice(customerId: string, accessPassId: string, input: {
    identityType: 'NETWORK_TOKEN';
    trustedDeviceIdentifier: string;
  }) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findFirst({
        where: { id: accessPassId, purchase: { customerId } },
        include: { deviceBinding: true, purchase: true },
      });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      if (pass.purchase.status !== PurchaseStatus.PAID) {
        throw new ConflictException('Le paiement de cet accès n’est pas confirmé.');
      }
      if (pass.status === AccessPassStatus.REVOKED || pass.status === AccessPassStatus.EXPIRED) {
        throw new ConflictException('Cet accès ne peut plus être associé.');
      }
      if (input.trustedDeviceIdentifier === 'IP') {
        throw new ConflictException('Une adresse IP ne peut pas être utilisée comme identité d’appareil.');
      }

      const trustedHash = createHash('sha256').update(input.trustedDeviceIdentifier).digest('hex');
      const binding = pass.deviceBinding;
      if (binding?.status === DeviceBindingStatus.ACTIVE &&
        binding.trustedDeviceIdentifier !== trustedHash) {
        await transaction.accessEvent.create({
          data: {
            accessPassId,
            eventType: 'DEVICE_BINDING_REJECTED',
            previousStatus: pass.status,
            newStatus: pass.status,
            source: 'CUSTOMER',
            idempotencyKey: randomUUID(),
            details: { reason: 'different_device', trustedIdentityHint: trustedHash.slice(0, 12) },
          },
        });
        throw new ConflictException('Cet accès est déjà associé à un autre appareil.');
      }
      if (binding?.status === DeviceBindingStatus.ACTIVE &&
        binding.trustedDeviceIdentifier === trustedHash) {
        await transaction.deviceBinding.update({
          where: { id: binding.id },
          data: { lastSeenAt: new Date(), lastUsedAt: new Date() },
        });
        return this.toPassSummary(pass);
      }

      const created = await transaction.deviceBinding.create({
        data: {
          accessPassId,
          identityType: input.identityType,
          deviceIdentifier: trustedHash,
          trustedDeviceIdentifier: trustedHash,
          lastSeenAt: new Date(),
          lastUsedAt: new Date(),
        },
      });
      await this.transition(
        transaction,
        accessPassId,
        pass.status === AccessPassStatus.READY
          ? AccessPassStatus.DEVICE_BINDING_PENDING
          : pass.status,
        'DEVICE_BOUND',
        'CUSTOMER',
        `device-bound:${accessPassId}:${created.id}`,
        { identityType: input.identityType, deviceFingerprint: trustedHash.slice(0, 12) },
      );
      return this.toPassSummary(await transaction.accessPass.findUniqueOrThrow({
        where: { id: accessPassId },
        include: { deviceBinding: true, purchase: true },
      }));
    });
  }

  async requestProvisioning(customerId: string, accessPassId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findFirst({
        where: { id: accessPassId, purchase: { customerId } },
        include: { deviceBinding: true, purchase: true },
      });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      if (pass.purchase.status !== PurchaseStatus.PAID) {
        throw new ConflictException('Le paiement n’est pas confirmé.');
      }
      if (!pass.deviceBinding || pass.deviceBinding.status !== DeviceBindingStatus.ACTIVE) {
        await this.transition(
          transaction,
          accessPassId,
          AccessPassStatus.DEVICE_BINDING_PENDING,
          'DEVICE_BINDING_PENDING',
          'CUSTOMER',
          `device-pending:${accessPassId}`,
        );
        return { status: AccessPassStatus.DEVICE_BINDING_PENDING, jobsCreated: 0 };
      }
      await this.transition(
        transaction,
        accessPassId,
        AccessPassStatus.PENDING_PROVISIONING,
        'ACCESS_PROVISIONING_REQUESTED',
        'CUSTOMER',
        `provision-requested:${accessPassId}`,
      );
      const key = `provision:${accessPassId}`;
      const existing = await transaction.accessProvisioningJob.findUnique({ where: { idempotencyKey: key } });
      if (!existing) {
        await transaction.accessProvisioningJob.create({
          data: {
            accessPassId,
            operation: AccessProvisioningOperation.PROVISION,
            idempotencyKey: key,
            status: AccessProvisioningJobStatus.PENDING,
            updatedAt: new Date(),
          },
        });
      }
      return { status: AccessPassStatus.PENDING_PROVISIONING, jobsCreated: existing ? 0 : 1 };
    });
  }

  async processDueJobs() {
    if (process.env.ACCESS_LIVE_ENABLED === 'true' || process.env.NETWORK_PROVIDER_MODE !== 'mock') {
      return;
    }
    const jobs = await this.prisma.accessProvisioningJob.findMany({
      where: {
        status: { in: [AccessProvisioningJobStatus.PENDING, AccessProvisioningJobStatus.RETRY] },
        nextAttemptAt: { lte: new Date() },
      },
      take: 50,
      orderBy: { nextAttemptAt: 'asc' },
    });
    for (const job of jobs) await this.processJob(job.id);
  }

  private async processJob(jobId: string) {
    const claimed = await this.prisma.$transaction(async (transaction) => {
      const job = await transaction.accessProvisioningJob.findUnique({
        where: { id: jobId },
        include: { accessPass: { include: { deviceBinding: true } } },
      });
      if (!job || job.status === AccessProvisioningJobStatus.SUCCEEDED ||
        job.status === AccessProvisioningJobStatus.DEAD_LETTER) return null;
      await transaction.accessProvisioningJob.update({
        where: { id: job.id },
        data: {
          status: AccessProvisioningJobStatus.PROCESSING,
          attempts: { increment: 1 },
          lastAttemptAt: new Date(),
        },
      });
      return job;
    });
    if (!claimed) return;

    try {
      const pass = await this.prisma.accessPass.findUnique({
        where: { id: claimed.accessPassId },
        include: { deviceBinding: true },
      });
      if (!pass?.deviceBinding) throw new Error('DEVICE_BINDING_MISSING');
      const trusted = pass.deviceBinding.trustedDeviceIdentifier;
      if (!trusted) throw new Error('DEVICE_IDENTITY_UNTRUSTED');

      await this.prisma.$transaction(async (transaction) => {
        await this.transition(
          transaction,
          pass.id,
          pass.status === AccessPassStatus.PENDING_PROVISIONING
            ? AccessPassStatus.PROVISIONING
            : pass.status,
          'ACCESS_PROVISIONING_REQUESTED',
          'ACCESS_JOB',
          `provision-processing:${pass.id}:${claimed.attempts + 1}`,
        );
      });
      const result = await this.network.provisionAccess(pass.id, trusted);
      await this.prisma.$transaction(async (transaction) => {
        await this.transition(
          transaction,
          pass.id,
          result.authorized ? AccessPassStatus.AUTHORIZED : AccessPassStatus.PROVISIONING_FAILED,
          result.authorized ? 'ACCESS_AUTHORIZED' : 'PROVISIONING_FAILED',
          'MOCK',
          `provision-result:${pass.id}:${claimed.id}:${claimed.attempts + 1}`,
          { mode: 'MOCK', internetAccess: false, reference: result.reference },
        );
        await transaction.accessProvisioningJob.update({
          where: { id: claimed.id },
          data: {
            status: result.authorized
              ? AccessProvisioningJobStatus.SUCCEEDED
              : AccessProvisioningJobStatus.RETRY,
            lastErrorCode: result.authorized ? null : 'PROVISIONING_FAILED',
            lastErrorMessage: result.authorized ? null : 'Autorisation mock temporairement refusée.',
            nextAttemptAt: result.authorized ? new Date() : new Date(Date.now() + 60_000),
          },
        });
      });
    } catch (reason) {
      const attempts = claimed.attempts + 1;
      const dead = attempts >= claimed.maxAttempts;
      await this.prisma.accessProvisioningJob.update({
        where: { id: claimed.id },
        data: {
          status: dead ? AccessProvisioningJobStatus.DEAD_LETTER : AccessProvisioningJobStatus.RETRY,
          nextAttemptAt: new Date(Date.now() + Math.min(3_600_000, 30_000 * 2 ** Math.min(attempts, 7))),
          lastErrorCode: reason instanceof Error ? reason.message.slice(0, 80) : 'PROVIDER_ERROR',
          lastErrorMessage: 'Échec technique sécurisé; aucun détail fournisseur n’est exposé.',
        },
      });
    }
  }

  async getCustomerPass(customerId: string, accessPassId: string) {
    const pass = await this.prisma.accessPass.findFirst({
      where: { id: accessPassId, purchase: { customerId } },
      include: {
        purchase: { select: { id: true, customerId: true, planNameSnapshot: true, amount: true, currency: true, createdAt: true, status: true } },
        deviceBinding: true,
        accessEvents: { orderBy: { createdAt: 'desc' }, take: 100 },
        provisioningJobs: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    return this.toDetailedPass(pass);
  }

  async getCustomerPasses(customerId: string, page: number, pageSize: number) {
    const where = { purchase: { customerId } };
    const [total, items] = await Promise.all([
      this.prisma.accessPass.count({ where }),
      this.prisma.accessPass.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          purchase: { select: { id: true, planNameSnapshot: true, amount: true, currency: true, createdAt: true, status: true } },
          deviceBinding: true,
        },
      }),
    ]);
    return { items: items.map((pass) => this.toDetailedPass(pass)), page, pageSize, total };
  }

  async listAdmin(query: { status?: AccessPassStatus; page: number; pageSize: number }) {
    const where: Prisma.AccessPassWhereInput = query.status ? { status: query.status } : {};
    const [total, items] = await Promise.all([
      this.prisma.accessPass.count({ where }),
      this.prisma.accessPass.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          purchase: { include: { customer: { select: { id: true, phone: true } } } },
          deviceBinding: true,
        },
      }),
    ]);
    return { items: items.map((pass) => this.toDetailedPass(pass)), page: query.page, pageSize: query.pageSize, total };
  }

  async getAdmin(accessPassId: string) {
    const pass = await this.prisma.accessPass.findUnique({
      where: { id: accessPassId },
      include: {
        purchase: { include: { customer: { select: { id: true, phone: true } }, plan: { select: { name: true } } } },
        deviceBinding: true,
        accessEvents: { orderBy: { createdAt: 'desc' }, take: 200 },
        provisioningJobs: { orderBy: { createdAt: 'desc' }, take: 100 },
      },
    });
    if (!pass) throw new NotFoundException('Accès introuvable.');
    return this.toDetailedPass(pass);
  }

  async suspend(accessPassId: string, adminId: string, reason: string) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findUnique({ where: { id: accessPassId } });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      await this.transition(
        transaction,
        accessPassId,
        AccessPassStatus.PAUSED,
        'ACCESS_PAUSED',
        'ADMIN',
        `admin-pause:${accessPassId}:${randomUUID()}`,
        { reason: reason.trim() },
      );
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'ACCESS_PASS_SUSPENDED',
          resource: 'AccessPass',
          resourceId: accessPassId,
          details: { reason: reason.trim(), mode: 'MOCK' },
        },
      });
      return pass.status;
    });
  }

  async revoke(accessPassId: string, adminId: string, reason: string) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findUnique({ where: { id: accessPassId }, include: { deviceBinding: true } });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      await this.transition(transaction, accessPassId, AccessPassStatus.REVOKED, 'ACCESS_REVOKED', 'ADMIN', `admin-revoke:${accessPassId}:${randomUUID()}`, { reason: reason.trim() });
      await transaction.accessPass.update({
        where: { id: accessPassId },
        data: { revokedAt: new Date() },
      });
      if (pass.deviceBinding?.status === DeviceBindingStatus.ACTIVE) {
        await transaction.deviceBinding.update({
          where: { id: pass.deviceBinding.id },
          data: { status: DeviceBindingStatus.REVOKED, revokedAt: new Date() },
        });
      }
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'ACCESS_PASS_REVOKED',
          resource: 'AccessPass',
          resourceId: accessPassId,
          details: { reason: reason.trim(), mode: 'MOCK' },
        },
      });
      return AccessPassStatus.REVOKED;
    });
  }

  async resetDeviceBinding(accessPassId: string, adminId: string, reason: string) {
    return this.prisma.$transaction(async (transaction) => {
      const pass = await transaction.accessPass.findUnique({ where: { id: accessPassId }, include: { deviceBinding: true } });
      if (!pass) throw new NotFoundException('Accès introuvable.');
      if (!pass.deviceBinding) throw new ConflictException('Aucun appareil associé.');
      await transaction.deviceBinding.update({
        where: { id: pass.deviceBinding.id },
        data: { status: DeviceBindingStatus.REVOKED, revokedAt: new Date() },
      });
      await transaction.accessPass.update({
        where: { id: pass.id },
        data: { status: AccessPassStatus.DEVICE_BINDING_PENDING },
      });
      await transaction.accessEvent.create({
        data: {
          accessPassId: pass.id,
          eventType: 'DEVICE_BINDING_RESET',
          previousStatus: pass.status,
          newStatus: AccessPassStatus.DEVICE_BINDING_PENDING,
          source: 'ADMIN',
          idempotencyKey: `device-reset:${pass.id}:${randomUUID()}`,
          details: { reason: reason.trim() },
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'DEVICE_BINDING_RESET',
          resource: 'AccessPass',
          resourceId: pass.id,
          details: { reason: reason.trim() },
        },
      });
      return { status: AccessPassStatus.DEVICE_BINDING_PENDING };
    });
  }

  async retryJob(jobId: string, adminId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const job = await transaction.accessProvisioningJob.findUnique({ where: { id: jobId } });
      if (!job) throw new NotFoundException('Tâche introuvable.');
      if (job.status === AccessProvisioningJobStatus.SUCCEEDED) {
        throw new ConflictException('Cette tâche a déjà réussi.');
      }
      await transaction.accessProvisioningJob.update({
        where: { id: job.id },
        data: {
          status: AccessProvisioningJobStatus.PENDING,
          nextAttemptAt: new Date(),
          lastErrorMessage: null,
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'ACCESS_JOB_RETRIED',
          resource: 'AccessProvisioningJob',
          resourceId: job.id,
          details: { previousStatus: job.status },
        },
      });
      return { status: AccessProvisioningJobStatus.PENDING };
    });
  }

  async listJobs(query: { status?: AccessProvisioningJobStatus; page: number; pageSize: number }) {
    const where: Prisma.AccessProvisioningJobWhereInput = query.status ? { status: query.status } : {};
    const [total, items] = await Promise.all([
      this.prisma.accessProvisioningJob.count({ where }),
      this.prisma.accessProvisioningJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { accessPass: { select: { id: true, status: true } } },
      }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  private toPassSummary(pass: { id: string; status: AccessPassStatus; initialSeconds: number; remainingSeconds: number; activatedAt: Date | null; expiresAt: Date | null; purchase: { id: string; planNameSnapshot: string; amount: number; currency: string; createdAt: Date; status: PurchaseStatus } }) {
    return {
      id: pass.id,
      purchaseId: pass.purchase.id,
      planName: pass.purchase.planNameSnapshot,
      amount: pass.purchase.amount,
      currency: pass.purchase.currency,
      purchasedAt: pass.purchase.createdAt,
      purchaseStatus: pass.purchase.status,
      initialSeconds: pass.initialSeconds,
      remainingSeconds: pass.remainingSeconds,
      status: pass.status,
      activatedAt: pass.activatedAt,
      expiresAt: pass.expiresAt,
      simulationMode: true,
    };
  }

  private toDetailedPass(pass: DetailedAccessPassInput) {
    const purchase = pass.purchase;
    return {
      id: pass.id,
      purchaseId: purchase.id,
      planName: purchase.planNameSnapshot ?? purchase.plan?.name ?? 'Forfait',
      amount: purchase.amount,
      currency: purchase.currency,
      purchasedAt: purchase.createdAt,
      purchaseStatus: purchase.status,
      initialSeconds: pass.initialSeconds,
      remainingSeconds: pass.remainingSeconds,
      status: pass.status,
      activatedAt: pass.activatedAt,
      expiresAt: pass.expiresAt,
      revokedAt: pass.revokedAt ?? null,
      deviceBinding: pass.deviceBinding
        ? {
            status: pass.deviceBinding.status,
            identityType: pass.deviceBinding.identityType,
            fingerprint: pass.deviceBinding.trustedDeviceIdentifier?.slice(0, 12) ?? null,
            boundAt: pass.deviceBinding.boundAt,
            lastSeenAt: pass.deviceBinding.lastSeenAt ?? pass.deviceBinding.lastUsedAt,
          }
        : null,
      accessEvents: (pass.accessEvents ?? []).map((event) => ({
        id: event.id,
        eventType: event.eventType,
        previousStatus: event.previousStatus,
        newStatus: event.newStatus,
        source: event.source,
        createdAt: event.createdAt,
      })),
      provisioningJobs: (pass.provisioningJobs ?? []).map((job) => ({
        id: job.id,
        operation: job.operation,
        status: job.status,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        nextAttemptAt: job.nextAttemptAt,
        lastErrorCode: job.lastErrorCode,
        createdAt: job.createdAt,
      })),
      simulationMode: true,
    };
  }
}
