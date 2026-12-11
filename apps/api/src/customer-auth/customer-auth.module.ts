import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../common/customer-session.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { CustomerAuthController } from './customer-auth.controller';
import { CustomerAuthService } from './customer-auth.service';
import {
  OTP_DELIVERY_PROVIDER,
  TestOtpDeliveryProvider,
} from './otp-provider';

@Module({
  imports: [PrismaModule],
  controllers: [CustomerAuthController],
  providers: [
    CustomerAuthService,
    CustomerSessionGuard,
    TestOtpDeliveryProvider,
    { provide: OTP_DELIVERY_PROVIDER, useExisting: TestOtpDeliveryProvider },
  ],
  exports: [CustomerAuthService, CustomerSessionGuard],
})
export class CustomerAuthModule {}
