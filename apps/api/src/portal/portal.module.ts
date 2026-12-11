import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

@Module({
  controllers: [PortalController],
  providers: [PortalService, AccessTokenGuard, RolesGuard],
})
export class PortalModule {}
