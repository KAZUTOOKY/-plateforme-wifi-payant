import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ACCESS_CONTROL_PROVIDER } from './access-control-provider';
import { AccessManagementService } from './access-management.service';
import { AdminAccessController } from './admin-access.controller';
import { AccessCustomerController } from './access.controller';
import { MockAccessControlProvider } from './mock-access-control.provider';

@Module({
  imports: [PrismaModule],
  controllers: [AccessCustomerController, AdminAccessController],
  providers: [
    AccessManagementService,
    MockAccessControlProvider,
    {
      provide: ACCESS_CONTROL_PROVIDER,
      useExisting: MockAccessControlProvider,
    },
  ],
  exports: [AccessManagementService],
})
export class AccessModule {}
