import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CustomerStatus, PlanStatus, Prisma, PurchaseStatus } from '@prisma/client';
import { parsePhoneNumber } from 'libphonenumber-js';
import { PrismaService } from '../prisma/prisma.service';
import { SimulationService } from '../simulation/simulation.service';
import { maskPhone } from '../customer-auth/phone';

interface Page {
  page: number;
  pageSize: number;
}

@Injectable()
export class CustomerService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SimulationService) private readonly simulation: SimulationService,
  ) {}

  async getProfile(customerId: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        phone: true,
        phoneVerifiedAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
      },
    });
    if (!customer) throw new NotFoundException('Compte client introuvable.');
    return this.toPublicCustomer(customer);
  }

  async getPurchases(customerId: string, page: Page) {
    const where = { customerId };
    const [total, purchases] = await Promise.all([
      this.prisma.purchase.count({ where }),
      this.prisma.purchase.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
        select: {
          id: true,
          planId: true,
          amount: true,
          currency: true,
          durationSeconds: true,
          validitySecondsSnapshot: true,
          validityStartRule: true,
          status: true,
          createdAt: true,
          planNameSnapshot: true,
          shortDescriptionSnapshot: true,
          descriptionSnapshot: true,
          conditionsSnapshot: true,
        },
      }),
    ]);
    return {
      items: purchases.map((purchase) => this.toCustomerPurchase(purchase)),
      page: page.page,
      pageSize: page.pageSize,
      total,
    };
  }

  async getPurchase(customerId: string, purchaseId: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id: purchaseId, customerId },
      select: {
        id: true,
        planId: true,
        amount: true,
        currency: true,
        durationSeconds: true,
        validitySecondsSnapshot: true,
        validityStartRule: true,
        status: true,
        createdAt: true,
        planNameSnapshot: true,
        shortDescriptionSnapshot: true,
        descriptionSnapshot: true,
        conditionsSnapshot: true,
      },
    });
    if (!purchase) throw new NotFoundException('Commande introuvable.');
    return this.toCustomerPurchase(purchase);
  }

  async preparePurchase(customerId: string, planId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Plan" WHERE "id" = ${planId}::uuid FOR UPDATE
      `;
      if (lockedRows.length === 0) throw new NotFoundException('Forfait indisponible.');
      const plan = await transaction.plan.findUnique({ where: { id: planId } });
      if (!plan || plan.status !== PlanStatus.ACTIVE) {
        throw new ConflictException('Ce forfait n’est plus disponible à la vente.');
      }

      const purchase = await transaction.purchase.create({
        data: {
          customerId,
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
          status: PurchaseStatus.PENDING,
        },
        select: {
          id: true,
          planId: true,
          planNameSnapshot: true,
          amount: true,
          currency: true,
          durationSeconds: true,
          validitySecondsSnapshot: true,
          validityStartRule: true,
          status: true,
          createdAt: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          action: 'CUSTOMER_PURCHASE_PREPARED',
          resource: 'Purchase',
          resourceId: purchase.id,
          details: {
            planId: plan.id,
            amount: purchase.amount,
            currency: purchase.currency,
            paymentCreated: false,
            accessPassCreated: false,
          },
        },
      });
      return purchase;
    });
  }

  async getAccessPasses(customerId: string, page: Page) {
    const where = { customerId, accessPass: { isNot: null } };
    const [total, purchases] = await Promise.all([
      this.prisma.purchase.count({ where }),
      this.prisma.purchase.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
        select: {
          id: true,
          amount: true,
          currency: true,
          status: true,
          createdAt: true,
          planNameSnapshot: true,
          accessPass: {
            select: {
              id: true,
              initialSeconds: true,
              remainingSeconds: true,
              status: true,
              activatedAt: true,
            },
          },
        },
      }),
    ]);

    const withPass = purchases.filter((purchase) => purchase.accessPass !== null);
    const items = await Promise.all(withPass.map(async (purchase) => {
      const accessPass = purchase.accessPass;
      if (!accessPass) throw new NotFoundException('Accès introuvable.');
      const snapshot = await this.simulation.getCustomerAccessSnapshot(customerId, accessPass.id);
      return {
        id: accessPass.id,
        purchaseId: purchase.id,
        planName: purchase.planNameSnapshot,
        amount: purchase.amount,
        currency: purchase.currency,
        purchaseStatus: purchase.status,
        purchasedAt: purchase.createdAt,
        initialSeconds: snapshot.initialSeconds,
        remainingSeconds: snapshot.remainingSeconds,
        remainingSecondsAt: snapshot.remainingSecondsAt,
        status: snapshot.status,
        activatedAt: snapshot.activatedAt,
        expiresAt: snapshot.expiresAt,
      };
    }));
    return { items, page: page.page, pageSize: page.pageSize, total };
  }

  async getSessions(customerId: string, page: Page) {
    const where = { accessPass: { purchase: { customerId } } };
    const [total, items] = await Promise.all([
      this.prisma.sessionEvent.count({ where }),
      this.prisma.sessionEvent.findMany({
        where,
        orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
        select: {
          id: true,
          type: true,
          receivedAt: true,
          accessPass: {
            select: {
              purchaseId: true,
              purchase: { select: { planNameSnapshot: true } },
            },
          },
        },
      }),
    ]);
    return {
      items: items.map((event) => ({
        id: event.id,
        type: event.type,
        occurredAt: event.receivedAt,
        purchaseId: event.accessPass.purchaseId,
        planName: event.accessPass.purchase.planNameSnapshot,
      })),
      page: page.page,
      pageSize: page.pageSize,
      total,
    };
  }

  async listAdminCustomers(query: {
    q?: string;
    status?: CustomerStatus;
    page: number;
    pageSize: number;
  }) {
    const where = this.adminCustomerWhere(query.q, query.status);
    const [total, customers] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          phone: true,
          status: true,
          createdAt: true,
          lastLoginAt: true,
          _count: { select: { purchases: true } },
        },
      }),
    ]);
    const ids = customers.map((customer) => customer.id);
    const passes = ids.length
      ? await this.prisma.purchase.findMany({
          where: { customerId: { in: ids }, accessPass: { isNot: null } },
          select: { customerId: true },
        })
      : [];
    const passCounts = new Map<string, number>();
    for (const pass of passes) {
      passCounts.set(pass.customerId, (passCounts.get(pass.customerId) ?? 0) + 1);
    }

    return {
      items: customers.map((customer) => ({
        id: customer.id,
        phoneMasked: customer.phone ? maskPhone(customer.phone) : null,
        status: customer.status,
        createdAt: customer.createdAt,
        lastLoginAt: customer.lastLoginAt,
        purchaseCount: customer._count.purchases,
        accessPassCount: passCounts.get(customer.id) ?? 0,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getAdminCustomer(customerId: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        phone: true,
        phoneVerifiedAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
      },
    });
    if (!customer) throw new NotFoundException('Compte client introuvable.');

    const [purchases, accessPasses, sessions, notes, auditLogs] = await Promise.all([
      this.getPurchases(customerId, { page: 1, pageSize: 50 }),
      this.getAccessPasses(customerId, { page: 1, pageSize: 50 }),
      this.getSessions(customerId, { page: 1, pageSize: 50 }),
      this.prisma.customerNote.findMany({
        where: { customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: {
          id: true,
          content: true,
          createdAt: true,
          authorAdmin: { select: { name: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { resource: 'Customer', resourceId: customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: { id: true, action: true, details: true, createdAt: true, adminId: true },
      }),
    ]);

    return {
      customer: this.toPublicCustomer(customer),
      purchases,
      accessPasses,
      sessions,
      notes,
      auditLogs,
    };
  }

  async updateStatus(
    customerId: string,
    status: Extract<CustomerStatus, 'ACTIVE' | 'SUSPENDED'>,
    rawReason: string,
    adminId: string,
  ) {
    const reason = rawReason.trim();
    if (reason.length < 3) throw new ConflictException('Une justification est obligatoire.');

    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.customer.findUnique({
        where: { id: customerId },
        select: { id: true, phone: true, status: true },
      });
      if (!current) throw new NotFoundException('Compte client introuvable.');
      if (
        current.status !== CustomerStatus.ACTIVE &&
        current.status !== CustomerStatus.SUSPENDED
      ) {
        throw new ConflictException('Ce compte ne peut pas changer de statut.');
      }
      if (current.status === status) {
        throw new ConflictException('Le compte possède déjà ce statut.');
      }

      const now = new Date();
      const changed = await transaction.customer.updateMany({
        where: { id: customerId, status: current.status },
        data: { status },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Le statut du compte a changé; rechargez la fiche.');
      }
      if (status === CustomerStatus.SUSPENDED) {
        await transaction.customerSession.updateMany({
          where: { customerId, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await transaction.auditLog.create({
        data: {
          adminId,
          action: status === CustomerStatus.SUSPENDED
            ? 'CUSTOMER_SUSPENDED'
            : 'CUSTOMER_REACTIVATED',
          resource: 'Customer',
          resourceId: customerId,
          details: { previousStatus: current.status, status, reason },
        },
      });
      return {
        id: current.id,
        phoneMasked: current.phone ? maskPhone(current.phone) : null,
        previousStatus: current.status,
        status,
        updatedAt: now,
      };
    });
  }

  async addNote(customerId: string, rawContent: string, adminId: string) {
    const content = rawContent.trim();
    if (content.length < 3) throw new ConflictException('La note est trop courte.');
    if (!(await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) {
      throw new NotFoundException('Compte client introuvable.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const note = await transaction.customerNote.create({
        data: { customerId, authorAdminId: adminId, content },
        select: { id: true, customerId: true, content: true, createdAt: true },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'CUSTOMER_NOTE_ADDED',
          resource: 'Customer',
          resourceId: customerId,
          details: { noteId: note.id },
        },
      });
      return note;
    });
  }

  private adminCustomerWhere(
    rawQuery: string | undefined,
    status: CustomerStatus | undefined,
  ): Prisma.CustomerWhereInput {
    const q = rawQuery?.trim();
    const where: Prisma.CustomerWhereInput = {};
    if (status) where.status = status;
    if (!q) return where;

    const conditions: Prisma.CustomerWhereInput[] = [
      { identifier: { contains: q, mode: 'insensitive' } },
    ];
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(q)) {
      conditions.push({ id: q });
    }
    const parsedPhone = parsePhoneNumber(q, 'CI');
    if (parsedPhone?.isValid()) {
      conditions.push({ phone: parsedPhone.number });
    } else {
      const phoneFragment = q.replace(/[^\d]/g, '');
      if (phoneFragment.length >= 4) {
        conditions.push({ phone: { contains: phoneFragment } });
      }
    }
    where.OR = conditions;
    return where;
  }

  private toPublicCustomer(customer: {
    id: string;
    phone: string | null;
    phoneVerifiedAt: Date | null;
    status: CustomerStatus;
    createdAt: Date;
    updatedAt: Date;
    lastLoginAt: Date | null;
  }) {
    return {
      id: customer.id,
      phoneMasked: customer.phone ? maskPhone(customer.phone) : null,
      phoneVerified: customer.phoneVerifiedAt !== null,
      status: customer.status,
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
      lastLoginAt: customer.lastLoginAt,
    };
  }

  private toCustomerPurchase(purchase: {
    id: string;
    planId: string;
    amount: number;
    currency: string;
    durationSeconds: number;
    validitySecondsSnapshot: number | null;
    validityStartRule: string;
    status: string;
    createdAt: Date;
    planNameSnapshot: string;
    shortDescriptionSnapshot: string | null;
    descriptionSnapshot: string | null;
    conditionsSnapshot: string | null;
  }) {
    return {
      id: purchase.id,
      planId: purchase.planId,
      amount: purchase.amount,
      currency: purchase.currency,
      durationSeconds: purchase.durationSeconds,
      validitySeconds: purchase.validitySecondsSnapshot,
      validityStartRule: purchase.validityStartRule,
      status: purchase.status,
      createdAt: purchase.createdAt,
      plan: {
        name: purchase.planNameSnapshot,
        shortDescription: purchase.shortDescriptionSnapshot,
        description: purchase.descriptionSnapshot,
      },
      conditions: purchase.conditionsSnapshot,
    };
  }
}
