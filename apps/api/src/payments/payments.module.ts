import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CinetPayPaymentProvider } from './cinetpay-payment-provider';
import { MockPaymentProvider } from './mock-payment-provider';
import { AdminPaymentsController } from './admin-payments.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [PaymentsService, MockPaymentProvider, CinetPayPaymentProvider],
  exports: [PaymentsService],
})
export class PaymentsModule {}
