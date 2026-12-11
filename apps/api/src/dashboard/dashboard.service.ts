import { Inject, Injectable, BadRequestException } from '@nestjs/common';
import {
  AccessPassStatus,
  AccessSessionStatus,
  PaymentProvider,
  PaymentStatus,
  PurchaseStatus,
} from '@prisma/client';
import type { DashboardStats } from '@wifi/shared' with { 'resolution-mode': 'import' };
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getStats(): Promise<DashboardStats> {
    const [customers, plans, activeSessions, pausedPasses, expiredPasses] =
      await this.prisma.$transaction([
        this.prisma.customer.count(),
        this.prisma.plan.count(),
        this.prisma.accessSession.count({
          where: { status: AccessSessionStatus.OPEN },
        }),
        this.prisma.accessPass.count({
          where: { status: AccessPassStatus.PAUSED },
        }),
        this.prisma.accessPass.count({
          where: { status: AccessPassStatus.EXPIRED },
        }),
      ]);
    return {
      customers,
      plans,
      activeSessions,
      pausedPasses,
      expiredPasses,
      simulationMode: true,
    };
  }

  private startOfUtcDay(now = new Date()) {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  private periodBounds(period = '30d', from?: string, to?: string) {
    const now = new Date();
    let start: Date;
    if (period === 'custom' && from && to) {
      start = new Date(from);
      const end = new Date(to);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
        throw new BadRequestException('Période personnalisée invalide.');
      }
      end.setUTCHours(23, 59, 59, 999);
      return { start, end };
    }
    const today = this.startOfUtcDay(now);
    if (period === '7d') start = new Date(today.getTime() - 6 * 86_400_000);
    else if (period === '90d') start = new Date(today.getTime() - 89 * 86_400_000);
    else if (period === 'year') start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    else start = new Date(today.getTime() - 29 * 86_400_000);
    return { start, end: now };
  }

  async overview(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const today = this.startOfUtcDay();
    const week = new Date(today.getTime() - 6 * 86_400_000);
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

    const [
      totalCustomers,
      newCustomersToday,
      newCustomersWeek,
      newCustomersMonth,
      suspendedCustomers,
      ordersToday,
      ordersWeek,
      ordersMonth,
      pendingOrders,
      cancelledOrders,
      activeSessions,
      pausedPasses,
      activePasses,
      expiredPasses,
      provisioningErrors,
      confirmedPayments,
      confirmedPeriodPayments,
    ] = await this.prisma.$transaction([
      this.prisma.customer.count(),
      this.prisma.customer.count({ where: { createdAt: { gte: today } } }),
      this.prisma.customer.count({ where: { createdAt: { gte: week } } }),
      this.prisma.customer.count({ where: { createdAt: { gte: month } } }),
      this.prisma.customer.count({ where: { status: 'SUSPENDED' } }),
      this.prisma.purchase.count({ where: { createdAt: { gte: today } } }),
      this.prisma.purchase.count({ where: { createdAt: { gte: week } } }),
      this.prisma.purchase.count({ where: { createdAt: { gte: month } } }),
      this.prisma.purchase.count({ where: { status: PurchaseStatus.PENDING } }),
      this.prisma.purchase.count({ where: { status: PurchaseStatus.CANCELLED } }),
      this.prisma.accessSession.count({ where: { status: AccessSessionStatus.OPEN } }),
      this.prisma.accessPass.count({ where: { status: AccessPassStatus.PAUSED } }),
      this.prisma.accessPass.count({ where: { status: AccessPassStatus.ACTIVE } }),
      this.prisma.accessPass.count({ where: { status: AccessPassStatus.EXPIRED } }),
      this.prisma.accessProvisioningJob.count({
        where: { status: { in: ['FAILED', 'DEAD_LETTER', 'RETRY'] } },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.CONFIRMED,
          provider: { not: PaymentProvider.SIMULATED },
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.CONFIRMED,
          provider: { not: PaymentProvider.SIMULATED },
          confirmedAt: { gte: start, lte: end },
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const totalConfirmedToday = await this.prisma.payment.aggregate({
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        confirmedAt: { gte: today },
      },
      _sum: { amount: true },
    });
    const totalConfirmedWeek = await this.prisma.payment.aggregate({
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        confirmedAt: { gte: week },
      },
      _sum: { amount: true },
    });
    const totalConfirmedMonth = await this.prisma.payment.aggregate({
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        confirmedAt: { gte: month },
      },
      _sum: { amount: true },
    });

    return {
      period: { period, start: start.toISOString(), end: end.toISOString(), timezone: 'Africa/Abidjan' },
      customers: {
        total: totalCustomers,
        today: newCustomersToday,
        week: newCustomersWeek,
        month: newCustomersMonth,
        suspended: suspendedCustomers,
      },
      sales: {
        today: ordersToday,
        week: ordersWeek,
        month: ordersMonth,
        pending: pendingOrders,
        cancelled: cancelledOrders,
      },
      revenue: {
        today: totalConfirmedToday._sum.amount ?? 0,
        week: totalConfirmedWeek._sum.amount ?? 0,
        month: totalConfirmedMonth._sum.amount ?? 0,
        historical: confirmedPayments._sum.amount ?? 0,
        period: confirmedPeriodPayments._sum.amount ?? 0,
        confirmedCount: confirmedPayments._count.id,
        currency: 'XOF',
      },
      wifi: {
        activeSessions,
        pausedPasses,
        activePasses,
        expiredPasses,
        provisioningErrors,
      },
      network: {
        routersConfigured: 0,
        routersConnected: 0,
        routersDisconnected: 0,
        wireGuard: 'NOT_CONFIGURED',
        radius: 'NOT_CONFIGURED',
        tasksPending: provisioningErrors,
        lastCommunicationAt: null,
      },
      mode: process.env.PAYMENT_LIVE_ENABLED === 'true' ? 'LABORATORY_OR_PRODUCTION' : 'SIMULATION',
      generatedAt: new Date().toISOString(),
    };
  }

  async revenue(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const payments = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        confirmedAt: { gte: start, lte: end },
      },
      select: { amount: true, confirmedAt: true },
      orderBy: { confirmedAt: 'asc' },
    });
    const buckets = new Map<string, number>();
    for (const payment of payments) {
      if (!payment.confirmedAt) continue;
      const key = payment.confirmedAt.toISOString().slice(0, 10);
      buckets.set(key, (buckets.get(key) ?? 0) + payment.amount);
    }
    return {
      currency: 'XOF',
      period: { start: start.toISOString(), end: end.toISOString(), timezone: 'Africa/Abidjan' },
      items: [...buckets].map(([date, amount]) => ({ date, amount })),
    };
  }

  async sales(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const purchases = await this.prisma.purchase.findMany({
      where: { status: PurchaseStatus.PAID, createdAt: { gte: start, lte: end } },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const buckets = new Map<string, number>();
    for (const purchase of purchases) {
      const key = purchase.createdAt.toISOString().slice(0, 10);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    return { items: [...buckets].map(([date, count]) => ({ date, count })) };
  }

  async paymentMethods(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const payments = await this.prisma.payment.groupBy({
      by: ['paymentMethod'],
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        confirmedAt: { gte: start, lte: end },
      },
      _count: { id: true },
      _sum: { amount: true },
    });
    return payments.map((item) => ({
      method: item.paymentMethod,
      count: item._count.id,
      amount: item._sum.amount ?? 0,
    }));
  }

  async popularPlans(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const purchases = await this.prisma.purchase.findMany({
      where: { status: PurchaseStatus.PAID, createdAt: { gte: start, lte: end } },
      select: { planNameSnapshot: true, amount: true },
    });
    const map = new Map<string, { count: number; amount: number }>();
    for (const purchase of purchases) {
      const current = map.get(purchase.planNameSnapshot) ?? { count: 0, amount: 0 };
      map.set(purchase.planNameSnapshot, {
        count: current.count + 1,
        amount: current.amount + purchase.amount,
      });
    }
    return [...map].map(([name, value]) => ({ name, ...value }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }

  async sessions(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const sessions = await this.prisma.accessSession.findMany({
      where: { connectedAt: { gte: start, lte: end } },
      select: { connectedAt: true, disconnectedAt: true, status: true },
      orderBy: { connectedAt: 'asc' },
    });
    const started = new Map<string, number>();
    const ended = new Map<string, number>();
    for (const session of sessions) {
      const key = session.connectedAt.toISOString().slice(0, 10);
      started.set(key, (started.get(key) ?? 0) + 1);
      if (session.disconnectedAt) {
        const endKey = session.disconnectedAt.toISOString().slice(0, 10);
        ended.set(endKey, (ended.get(endKey) ?? 0) + 1);
      }
    }
    const dates = new Set([...started.keys(), ...ended.keys()]);
    return [...dates].sort().map((date) => ({
      date,
      started: started.get(date) ?? 0,
      ended: ended.get(date) ?? 0,
    }));
  }

  async activity(page = 1, pageSize = 20) {
    const [total, entries] = await Promise.all([
      this.prisma.auditLog.count(),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          action: true,
          resource: true,
          resourceId: true,
          details: true,
          createdAt: true,
        },
      }),
    ]);
    return {
      items: entries.map((entry) => ({
        id: entry.id,
        type: entry.action,
        description: entry.action.replaceAll('_', ' ').toLowerCase(),
        severity: entry.action.includes('FAILED') || entry.action.includes('REVOKED') ? 'WARNING' : 'INFO',
        resource: entry.resource,
        resourceId: entry.resourceId,
        createdAt: entry.createdAt,
      })),
      page,
      pageSize,
      total,
    };
  }

  async alerts() {
    const [pendingOld, deadJobs, reconciliation, unknownPayments, invalidEvents] =
      await this.prisma.$transaction([
        this.prisma.payment.count({
          where: {
            status: { in: [PaymentStatus.PENDING, PaymentStatus.INITIALIZED, PaymentStatus.UNKNOWN] },
            createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) },
          },
        }),
        this.prisma.accessProvisioningJob.count({ where: { status: 'DEAD_LETTER' } }),
        this.prisma.accessSession.count({ where: { reconciliationRequired: true } }),
        this.prisma.payment.count({ where: { status: PaymentStatus.UNKNOWN } }),
        this.prisma.paymentEvent.count({ where: { signatureVerified: false } }),
      ]);
    const items = [
      ...(pendingOld ? [{ id: 'payments-pending', severity: 'WARNING', title: 'Paiements bloqués', description: `${pendingOld} paiement(s) restent en attente depuis plus de 30 minutes.`, status: 'OPEN' }] : []),
      ...(deadJobs ? [{ id: 'provisioning-dead', severity: 'ERROR', title: 'Provisioning en échec', description: `${deadJobs} tâche(s) réseau ont atteint DEAD_LETTER.`, status: 'OPEN' }] : []),
      ...(reconciliation ? [{ id: 'sessions-reconciliation', severity: 'WARNING', title: 'Sessions à réconcilier', description: `${reconciliation} session(s) nécessitent une vérification.`, status: 'OPEN' }] : []),
      ...(unknownPayments ? [{ id: 'payments-unknown', severity: 'ERROR', title: 'Paiements à vérifier', description: `${unknownPayments} paiement(s) sont dans un état inconnu.`, status: 'OPEN' }] : []),
      ...(invalidEvents ? [{ id: 'webhooks-invalid', severity: 'CRITICAL', title: 'Notifications invalides', description: `${invalidEvents} événement(s) webhook n’ont pas été validés.`, status: 'OPEN' }] : []),
    ];
    return { items, generatedAt: new Date().toISOString() };
  }

  async systemHealth() {
    let postgres: 'OPERATIONAL' | 'OFFLINE' = 'OPERATIONAL';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      postgres = 'OFFLINE';
    }
    const livePayments = process.env.PAYMENT_LIVE_ENABLED === 'true';
    const paymentProvider = livePayments ? 'OPERATIONAL' : 'SIMULATED';
    return {
      components: [
        { name: 'Frontend', status: 'OPERATIONAL', lastCheckedAt: new Date().toISOString(), details: 'Interface React disponible.' },
        { name: 'API backend', status: 'OPERATIONAL', lastCheckedAt: new Date().toISOString(), details: 'Processus NestJS actif.' },
        { name: 'PostgreSQL', status: postgres, lastCheckedAt: new Date().toISOString(), details: postgres === 'OPERATIONAL' ? 'Requête de santé réussie.' : 'Base de données indisponible.' },
        { name: 'File de tâches', status: 'SIMULATED', lastCheckedAt: new Date().toISOString(), details: 'Jobs persistants disponibles; worker réseau réel absent.' },
        { name: 'Fournisseur de paiement', status: paymentProvider, lastCheckedAt: new Date().toISOString(), details: livePayments ? 'Mode live configuré; disponibilité à vérifier auprès du fournisseur.' : 'Aucun paiement réel configuré.' },
        { name: 'FreeRADIUS', status: 'NOT_CONFIGURED', lastCheckedAt: new Date().toISOString(), details: 'Aucune intégration RADIUS réelle.' },
        { name: 'WireGuard', status: 'NOT_CONFIGURED', lastCheckedAt: new Date().toISOString(), details: 'Aucun tunnel réel configuré.' },
        { name: 'Routeurs MikroTik', status: 'NOT_CONFIGURED', lastCheckedAt: new Date().toISOString(), details: 'Aucun routeur réel enregistré.' },
      ],
      generatedAt: new Date().toISOString(),
    };
  }

  async exportCsv(period = '30d', from?: string, to?: string) {
    const { start, end } = this.periodBounds(period, from, to);
    const [overview, popular, paymentMethods] = await Promise.all([
      this.overview(period, from, to),
      this.popularPlans(period, from, to),
      this.paymentMethods(period, from, to),
    ]);
    const rows: string[][] = [
      ['rapport', 'tableau_de_bord'],
      ['periode_debut', start.toISOString()],
      ['periode_fin', end.toISOString()],
      ['fuseau', 'Africa/Abidjan'],
      ['devise', 'XOF'],
      [],
      ['type', 'libelle', 'valeur'],
      ['revenus_confirme_period', String(overview.revenue.period)],
      ['revenus_historiques', String(overview.revenue.historical)],
      ['commandes_payees_period', String(overview.sales.month)],
      ['clients_total', String(overview.customers.total)],
      [],
      ['forfait', 'nombre_achats_payes', 'montant_encaisse_xof'],
      ...popular.map((item) => [item.name, String(item.count), String(item.amount)]),
      [],
      ['moyen_paiement', 'nombre_confirmes', 'montant_encaisse_xof'],
      ...paymentMethods.map((item) => [item.method, String(item.count), String(item.amount)]),
    ];
    return rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n');
  }
}
