import { Module } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { HealthModule } from './health/health.module';
import { PlansModule } from './plans/plans.module';
import { PrismaModule } from './prisma/prisma.module';
import { SimulationModule } from './simulation/simulation.module';
import { SecurityModule } from './common/security.module';
import { PortalModule } from './portal/portal.module';
import { CustomerModule } from './customer/customer.module';
import { PaymentsModule } from './payments/payments.module';
import { AccessModule } from './access/access.module';
import { AccessTimerModule } from './timer/access-timer.module';

@Module({
  imports: [
    PrismaModule,
    SecurityModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    AuthModule,
    PlansModule,
    DashboardModule,
    SimulationModule,
    PortalModule,
    CustomerModule,
    PaymentsModule,
    AccessModule,
    AccessTimerModule,
    HealthModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
