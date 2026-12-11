import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CustomerSessionGuard, type CustomerRequest } from '../common/customer-session.guard';
import { assertTrustedWebOrigin } from '../common/trusted-web-origin';
import { InitializePaymentDto } from './dto/initialize-payment.dto';
import { PaymentsService } from './payments.service';

@Controller()
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Get('payments/config')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  configuration() {
    return this.payments.getConfiguration();
  }

  @Post('customer/me/purchases/:id/payments')
  @UseGuards(CustomerSessionGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  initialize(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) purchaseId: string,
    @Body(new ValidationPipe({ expectedType: InitializePaymentDto, whitelist: true, forbidNonWhitelisted: true }))
    input: InitializePaymentDto,
  ) {
    assertTrustedWebOrigin(request);
    return this.payments.initialize(request.customer.id, purchaseId, input.paymentMethod);
  }

  @Get('customer/me/payments/:id')
  @UseGuards(CustomerSessionGuard)
  getPayment(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) paymentId: string,
  ) {
    return this.payments.getCustomerPayment(request.customer.id, paymentId);
  }

  @Post('customer/me/payments/:id/simulate/:status')
  @UseGuards(CustomerSessionGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  simulate(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) paymentId: string,
    @Param('status') status: 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED',
  ) {
    assertTrustedWebOrigin(request);
    if (!['CONFIRMED', 'FAILED', 'CANCELLED', 'EXPIRED'].includes(status)) {
      throw new BadRequestException('État simulé invalide.');
    }
    return this.payments.simulatePayment(request.customer.id, paymentId, status);
  }

  @Post('webhooks/payments/cinetpay')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  webhook(@Req() request: Request) {
    const body = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(JSON.stringify(request.body ?? {}), 'utf8');
    const headers: Readonly<Record<string, string | undefined>> = {
      'x-cinetpay-signature': typeof request.headers['x-cinetpay-signature'] === 'string'
        ? request.headers['x-cinetpay-signature']
        : undefined,
    };
    return this.payments.handleWebhook(body, headers);
  }
}
