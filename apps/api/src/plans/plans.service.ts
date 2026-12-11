import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanStatus, ValidityStartRule, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreatePlanDto, PlanFieldsDto } from './dto/create-plan.dto';
import type { ListPlansQueryDto } from './dto/list-plans-query.dto';
import type { UpdatePlanDto } from './dto/update-plan.dto';

const MAX_INT = 2_147_483_647;

const publicPlanSelection = {
  id: true,
  name: true,
  shortDescription: true,
  description: true,
  icon: true,
  price: true,
  currency: true,
  durationSeconds: true,
  validitySeconds: true,
  validityStartRule: true,
  featured: true,
  conditions: true,
} satisfies Prisma.PlanSelect;

const adminPlanSelection = {
  ...publicPlanSelection,
  downloadSpeedLimitKbps: true,
  uploadSpeedLimitKbps: true,
  dataQuotaBytes: true,
  conditions: true,
  status: true,
  displayOrder: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { purchases: true } },
} satisfies Prisma.PlanSelect;

type AdminPlanRecord = Prisma.PlanGetPayload<{ select: typeof adminPlanSelection }>;

@Injectable()
export class PlansService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  listActive() {
    return this.prisma.plan.findMany({
      where: { status: PlanStatus.ACTIVE },
      orderBy: [{ displayOrder: 'asc' }, { featured: 'desc' }, { createdAt: 'desc' }],
      select: publicPlanSelection,
    });
  }

  async getActive(planId: string) {
    const plan = await this.prisma.plan.findFirst({
      where: { id: planId, status: PlanStatus.ACTIVE },
      select: publicPlanSelection,
    });
    if (!plan) throw new NotFoundException('Forfait indisponible.');
    return plan;
  }

  async listAdmin(query: ListPlansQueryDto) {
    const where: Prisma.PlanWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q.trim(), mode: 'insensitive' } },
              { shortDescription: { contains: query.q.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const sortBy = query.sortBy ?? 'displayOrder';
    const sortDirection = query.sortDirection ?? (sortBy === 'displayOrder' ? 'asc' : 'desc');
    const orderBy: Prisma.PlanOrderByWithRelationInput[] =
      sortBy === 'displayOrder'
        ? [
            { displayOrder: sortDirection },
            { featured: 'desc' },
            { createdAt: 'desc' },
          ]
        : [{ [sortBy]: sortDirection }, { id: 'asc' }];

    const [total, plans] = await Promise.all([
      this.prisma.plan.count({ where }),
      this.prisma.plan.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: adminPlanSelection,
      }),
    ]);
    return {
      items: plans.map((plan) => this.toAdminPlan(plan)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getAdmin(planId: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      select: adminPlanSelection,
    });
    if (!plan) throw new NotFoundException('Forfait introuvable.');
    return this.toAdminPlan(plan);
  }

  async create(input: CreatePlanDto, adminId: string) {
    if (typeof input.name !== 'string' || input.name.trim().length < 2) {
      throw new BadRequestException('Le nom du forfait est obligatoire.');
    }
    const price = input.price;
    if (typeof price !== 'number' || !Number.isSafeInteger(price) || price <= 0) {
      throw new BadRequestException('Le prix doit être un montant entier positif en FCFA.');
    }
    const durationSeconds = this.resolveDuration(input, true);
    const validitySeconds = this.resolveValidity(input, true);
    const validityStartRule = this.resolveValidityStartRule(input.validityStartRule);
    const plan = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.plan.create({
        data: {
          ...this.fields(input),
          name: input.name.trim(),
          price,
          currency: 'XOF',
          durationSeconds,
          validitySeconds,
          validityStartRule,
          status: PlanStatus.DRAFT,
        },
        select: adminPlanSelection,
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'PLAN_CREATED',
          resource: 'Plan',
          resourceId: created.id,
          details: {
            status: created.status,
            price: created.price,
            currency: created.currency,
            durationSeconds: created.durationSeconds,
          },
        },
      });
      return created;
    });
    return this.getAdmin(plan.id);
  }

  async update(planId: string, input: UpdatePlanDto, adminId: string) {
    const data: Prisma.PlanUpdateInput = {};
    if (input.name !== undefined) {
      if (typeof input.name !== 'string' || input.name.trim().length < 2) {
        throw new BadRequestException('Le nom du forfait doit contenir au moins deux caractères.');
      }
      data.name = input.name.trim();
    }
    if (input.shortDescription !== undefined) {
      data.shortDescription = this.nullableText(input.shortDescription);
    }
    if (input.description !== undefined) data.description = this.nullableText(input.description);
    if (input.icon !== undefined) data.icon = this.nullableText(input.icon);
    if (input.featured !== undefined) data.featured = input.featured;
    if (input.displayOrder !== undefined) data.displayOrder = input.displayOrder;
    if (input.conditions !== undefined) data.conditions = this.nullableText(input.conditions);
    if (input.downloadSpeedLimitKbps !== undefined) {
      data.downloadSpeedLimitKbps = input.downloadSpeedLimitKbps;
    }
    if (input.uploadSpeedLimitKbps !== undefined) {
      data.uploadSpeedLimitKbps = input.uploadSpeedLimitKbps;
    }
    if (input.price !== undefined) data.price = input.price;
    if (Object.hasOwn(input, 'currency') && input.currency !== undefined) {
      if (input.currency !== 'XOF') throw new BadRequestException('La devise XOF est la seule prise en charge.');
      data.currency = 'XOF';
    }
    const durationSeconds = this.resolveDuration(input, false);
    if (durationSeconds !== undefined) data.durationSeconds = durationSeconds;
    const validitySeconds = this.resolveValidity(input, false);
    if (validitySeconds !== undefined) data.validitySeconds = validitySeconds;
    if (Object.hasOwn(input, 'validityStartRule') && input.validityStartRule !== undefined) {
      data.validityStartRule = this.resolveValidityStartRule(input.validityStartRule);
    }
    if (Object.hasOwn(input, 'dataQuotaBytes') && input.dataQuotaBytes !== undefined) {
      data.dataQuotaBytes = this.toQuota(input.dataQuotaBytes);
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Aucune modification de forfait fournie.');
    }
    if (data.price !== undefined && typeof data.price === 'number' && data.price <= 0) {
      throw new BadRequestException('Le prix doit être un montant entier positif en FCFA.');
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      const current = await this.lockPlan(transaction, planId);
      if (current.status === PlanStatus.ARCHIVED) {
        throw new ConflictException('Un forfait archivé ne peut plus être modifié.');
      }
      const plan = await transaction.plan.update({
        where: { id: planId },
        data,
        select: adminPlanSelection,
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'PLAN_UPDATED',
          resource: 'Plan',
          resourceId: planId,
          details: { changedFields: Object.keys(data) },
        },
      });
      return plan;
    });
    return this.toAdminPlan(updated);
  }

  async updateStatus(
    planId: string,
    status: PlanStatus,
    adminId: string,
  ) {
    const updated = await this.prisma.$transaction(async (transaction) => {
      const current = await this.lockPlan(transaction, planId);
      if (current.status === PlanStatus.ARCHIVED && status !== PlanStatus.ARCHIVED) {
        throw new ConflictException('Un forfait archivé ne peut pas être réactivé.');
      }
      if (status === PlanStatus.ACTIVE && current.price <= 0) {
        throw new ConflictException('Un forfait doit avoir un prix positif avant publication.');
      }
      if (current.status === status) {
        const existing = await transaction.plan.findUnique({
          where: { id: planId },
          select: adminPlanSelection,
        });
        if (!existing) throw new NotFoundException('Forfait introuvable.');
        return existing;
      }
      const plan = await transaction.plan.update({
        where: { id: planId },
        data: {
          status,
          ...(status === PlanStatus.ARCHIVED ? { archivedAt: new Date() } : {}),
        },
        select: adminPlanSelection,
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: status === PlanStatus.ARCHIVED ? 'PLAN_ARCHIVED' : 'PLAN_STATUS_CHANGED',
          resource: 'Plan',
          resourceId: planId,
          details: { previousStatus: current.status, status },
        },
      });
      return plan;
    });
    return this.toAdminPlan(updated);
  }

  async duplicate(planId: string, adminId: string) {
    const duplicate = await this.prisma.$transaction(async (transaction) => {
      const source = await this.lockPlan(transaction, planId);
      const plan = await transaction.plan.create({
        data: {
          name: `${source.name} (copie)`.slice(0, 100),
          shortDescription: source.shortDescription,
          description: source.description,
          icon: source.icon,
          price: source.price,
          currency: source.currency,
          durationSeconds: source.durationSeconds,
          validitySeconds: source.validitySeconds,
          validityStartRule: source.validityStartRule,
          downloadSpeedLimitKbps: source.downloadSpeedLimitKbps,
          uploadSpeedLimitKbps: source.uploadSpeedLimitKbps,
          dataQuotaBytes: source.dataQuotaBytes,
          conditions: source.conditions,
          displayOrder: source.displayOrder,
          featured: false,
          status: PlanStatus.DRAFT,
        },
        select: adminPlanSelection,
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'PLAN_DUPLICATED',
          resource: 'Plan',
          resourceId: plan.id,
          details: { sourcePlanId: source.id },
        },
      });
      return plan;
    });
    return this.getAdmin(duplicate.id);
  }

  private async lockPlan(
    transaction: Prisma.TransactionClient,
    planId: string,
  ) {
    const rows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Plan" WHERE "id" = ${planId}::uuid FOR UPDATE
    `;
    if (rows.length === 0) throw new NotFoundException('Forfait introuvable.');
    const plan = await transaction.plan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Forfait introuvable.');
    return plan;
  }

  private fields(
    input: PlanFieldsDto,
  ): Omit<Prisma.PlanCreateInput, 'name' | 'price' | 'durationSeconds'> {
    return {
      ...(input.shortDescription !== undefined
        ? { shortDescription: this.nullableText(input.shortDescription) }
        : {}),
      ...(input.description !== undefined
        ? { description: this.nullableText(input.description) }
        : {}),
      ...(input.icon !== undefined ? { icon: this.nullableText(input.icon) } : {}),
      ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
      ...(input.featured !== undefined ? { featured: input.featured } : {}),
      ...(input.downloadSpeedLimitKbps !== undefined
        ? { downloadSpeedLimitKbps: input.downloadSpeedLimitKbps }
        : {}),
      ...(input.uploadSpeedLimitKbps !== undefined
        ? { uploadSpeedLimitKbps: input.uploadSpeedLimitKbps }
        : {}),
      ...(input.dataQuotaBytes !== undefined
        ? { dataQuotaBytes: this.toQuota(input.dataQuotaBytes) }
        : {}),
      ...(input.conditions !== undefined
        ? { conditions: this.nullableText(input.conditions) }
        : {}),
    };
  }

  private resolveDuration(input: PlanFieldsDto, required: true): number;
  private resolveDuration(input: PlanFieldsDto, required: false): number | undefined;
  private resolveDuration(
    input: PlanFieldsDto,
    required: boolean,
  ): number | undefined {
    const secondsProvided = input.durationSeconds !== undefined;
    const hoursProvided = input.durationHours !== undefined;
    const minutesProvided = input.durationMinutes !== undefined;
    const remainderProvided = input.durationSecondsRemainder !== undefined;
    if (secondsProvided && (hoursProvided || minutesProvided || remainderProvided)) {
      throw new BadRequestException('Fournissez la durée en secondes ou en heures/minutes, pas les deux.');
    }
    if (secondsProvided) {
      if (!Number.isSafeInteger(input.durationSeconds) || Number(input.durationSeconds) <= 0) {
        throw new BadRequestException('La durée de connexion doit être un nombre entier positif.');
      }
      return input.durationSeconds;
    }
    if (!hoursProvided && !minutesProvided && !remainderProvided) {
      if (required) throw new BadRequestException('La durée de connexion est obligatoire.');
      return undefined;
    }
    if (!hoursProvided || !minutesProvided) {
      throw new BadRequestException('Les heures et les minutes doivent être fournies ensemble.');
    }
    const hours = input.durationHours;
    const minutes = input.durationMinutes;
    if (hours === undefined || minutes === undefined) {
      throw new BadRequestException('Les heures et les minutes doivent être fournies ensemble.');
    }
    const seconds = hours * 3_600 + minutes * 60 + (input.durationSecondsRemainder ?? 0);
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_INT) {
      throw new BadRequestException('La durée totale doit être positive et ne pas dépasser la limite autorisée.');
    }
    return seconds;
  }

  private resolveValidity(input: PlanFieldsDto, required: true): number | null;
  private resolveValidity(
    input: PlanFieldsDto,
    required: false,
  ): number | null | undefined;
  private resolveValidity(
    input: PlanFieldsDto,
    required: boolean,
  ): number | null | undefined {
    const secondsProvided = input.validitySeconds !== undefined;
    const amountProvided = input.validityAmount !== undefined;
    const unitProvided = input.validityUnit !== undefined;
    if (secondsProvided && (amountProvided || unitProvided)) {
      throw new BadRequestException('Fournissez la validité en secondes ou en heures/jours, pas les deux.');
    }
    if (secondsProvided) {
      if (input.validitySeconds === null) return null;
      if (!Number.isSafeInteger(input.validitySeconds) || Number(input.validitySeconds) <= 0) {
        throw new BadRequestException('La validité doit être un nombre entier positif.');
      }
      return input.validitySeconds;
    }
    if (!amountProvided && !unitProvided) return required ? null : undefined;
    if (!amountProvided || !unitProvided) {
      throw new BadRequestException('La durée et l’unité de validité sont obligatoires ensemble.');
    }
    const amount = input.validityAmount;
    const unit = input.validityUnit;
    if (amount === undefined || unit === undefined) {
      throw new BadRequestException('La durée et l’unité de validité sont obligatoires ensemble.');
    }
    const multiplier = unit === 'DAYS' ? 86_400 : 3_600;
    const seconds = amount * multiplier;
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_INT) {
      throw new BadRequestException('La validité dépasse la limite autorisée.');
    }
    return seconds;
  }

  private resolveValidityStartRule(
    value: PlanFieldsDto['validityStartRule'],
  ): ValidityStartRule {
    if (value === 'FIRST_CONNECTION') return ValidityStartRule.FIRST_CONNECTION;
    return ValidityStartRule.PAYMENT_CONFIRMED;
  }

  private nullableText(value: string | null): string | null {
    return value?.trim() || null;
  }

  private toQuota(value: string | null): bigint | null {
    if (value === null) return null;
    const quota = BigInt(value);
    if (quota <= 0n) throw new BadRequestException('Le quota doit être positif.');
    return quota;
  }

  private toAdminPlan(plan: AdminPlanRecord) {
    const { dataQuotaBytes, _count, ...record } = plan;
    return {
      ...record,
      dataQuotaBytes: dataQuotaBytes?.toString() ?? null,
      purchaseCount: _count.purchases,
    };
  }
}
