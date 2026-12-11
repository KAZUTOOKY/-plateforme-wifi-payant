import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';
import { DashboardController } from './dashboard.controller';
import { AdminDashboardController } from './admin-dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  controllers: [DashboardController, AdminDashboardController],
  providers: [DashboardService, AccessTokenGuard, RolesGuard],
})
export class DashboardModule {}
