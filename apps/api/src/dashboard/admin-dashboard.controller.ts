import { Controller, Get, Header, Inject, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { DashboardService } from './dashboard.service';

@Controller('admin/dashboard')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN, AdminRole.SUPPORT)
export class AdminDashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get('overview')
  overview(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.overview(period, from, to);
  }

  @Get('revenue')
  revenue(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.revenue(period, from, to);
  }

  @Get('sales')
  sales(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.sales(period, from, to);
  }

  @Get('sessions')
  sessions(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.sessions(period, from, to);
  }

  @Get('payment-methods')
  paymentMethods(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.paymentMethods(period, from, to);
  }

  @Get('popular-plans')
  popularPlans(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.dashboard.popularPlans(period, from, to);
  }

  @Get('activity')
  activity(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.dashboard.activity(
      Number.isSafeInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1,
      Number.isSafeInteger(Number(pageSize)) && Number(pageSize) > 0 && Number(pageSize) <= 100
        ? Number(pageSize)
        : 20,
    );
  }

  @Get('alerts')
  alerts() {
    return this.dashboard.alerts();
  }

  @Get('system-health')
  systemHealth() {
    return this.dashboard.systemHealth();
  }

  @Get('export.csv')
  @Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exportCsv(
    @Query('period') period: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() response: Response,
  ) {
    const csv = await this.dashboard.exportCsv(period, from, to);
    response.setHeader('Content-Disposition', 'attachment; filename="dashboard-report.csv"');
    response.send(`\uFEFF${csv}`);
  }
}
