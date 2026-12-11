import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  CUSTOMER_SESSION_COOKIE,
  CustomerSessionGuard,
  type CustomerRequest,
} from '../common/customer-session.guard';
import { assertTrustedWebOrigin } from '../common/trusted-web-origin';
import { CustomerAuthService } from '../customer-auth/customer-auth.service';
import { CreateCustomerPurchaseDto } from './dto/create-customer-purchase.dto';
import { CustomerHistoryQueryDto } from './dto/customer-history-query.dto';
import { CustomerPhoneDto, VerifyCustomerPhoneDto } from './dto/customer-phone.dto';
import { CustomerService } from './customer.service';

@Controller('customer/me')
@UseGuards(CustomerSessionGuard)
export class CustomerController {
  constructor(
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(CustomerAuthService) private readonly auth: CustomerAuthService,
  ) {}

  @Get()
  profile(@Req() request: CustomerRequest) {
    return this.customers.getProfile(request.customer.id);
  }

  @Post('purchases')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  preparePurchase(
    @Req() request: CustomerRequest,
    @Body(new ValidationPipe({ expectedType: CreateCustomerPurchaseDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CreateCustomerPurchaseDto,
  ) {
    assertTrustedWebOrigin(request);
    return this.customers.preparePurchase(request.customer.id, input.planId);
  }

  @Get('purchases')
  purchases(
    @Req() request: CustomerRequest,
    @Query(new ValidationPipe({ expectedType: CustomerHistoryQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: CustomerHistoryQueryDto,
  ) {
    return this.customers.getPurchases(request.customer.id, query);
  }

  @Get('purchases/:id')
  purchase(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) purchaseId: string,
  ) {
    return this.customers.getPurchase(request.customer.id, purchaseId);
  }

  @Get('sessions')
  sessions(
    @Req() request: CustomerRequest,
    @Query(new ValidationPipe({ expectedType: CustomerHistoryQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: CustomerHistoryQueryDto,
  ) {
    return this.customers.getSessions(request.customer.id, query);
  }

  @Post('phone/otp')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  requestPhoneChangeOtp(
    @Req() request: CustomerRequest,
    @Body(new ValidationPipe({ expectedType: CustomerPhoneDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CustomerPhoneDto,
  ) {
    assertTrustedWebOrigin(request);
    return this.auth.requestPhoneChangeOtp(request.customer.id, input.phone);
  }

  @Patch('phone')
  async changePhone(
    @Req() request: CustomerRequest,
    @Body(new ValidationPipe({ expectedType: VerifyCustomerPhoneDto, whitelist: true, forbidNonWhitelisted: true }))
    input: VerifyCustomerPhoneDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertTrustedWebOrigin(request);
    const result = await this.auth.changePhone(request.customer.id, input.phone, input.code);
    response.clearCookie(CUSTOMER_SESSION_COOKIE, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api',
    });
    return { ...result, reauthenticationRequired: true };
  }
}
