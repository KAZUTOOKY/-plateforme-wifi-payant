import {
  Body,
  Controller,
  Inject,
  Post,
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import type { Request } from 'express';
import { assertTrustedWebOrigin } from '../common/trusted-web-origin';
import { CUSTOMER_SESSION_COOKIE } from '../common/customer-session.guard';
import { CustomerAuthService } from './customer-auth.service';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';

const CUSTOMER_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const customerCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api',
  maxAge: CUSTOMER_SESSION_TTL_MS,
});

const customerCookieClearOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api',
});

@Controller('customer-auth')
export class CustomerAuthController {
  constructor(
    @Inject(CustomerAuthService) private readonly auth: CustomerAuthService,
  ) {}

  @Post('request-otp')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  requestOtp(
    @Body(new ValidationPipe({ expectedType: RequestOtpDto, whitelist: true, forbidNonWhitelisted: true }))
    input: RequestOtpDto,
  ) {
    return this.auth.requestLoginOtp(input.phone);
  }

  @Post('verify-otp')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async verifyOtp(
    @Body(new ValidationPipe({ expectedType: VerifyOtpDto, whitelist: true, forbidNonWhitelisted: true }))
    input: VerifyOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertTrustedWebOrigin(request);
    const result = await this.auth.verifyLoginOtp(input.phone, input.code);
    response.cookie(CUSTOMER_SESSION_COOKIE, result.sessionToken, customerCookieOptions());
    return {
      customer: result.customer,
      sessionExpiresAt: result.sessionExpiresAt,
      simulationMode: result.simulationMode,
    };
  }

  @Post('logout')
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertTrustedWebOrigin(request);
    const token = request.cookies?.[CUSTOMER_SESSION_COOKIE];
    await this.auth.logout(token);
    response.clearCookie(CUSTOMER_SESSION_COOKIE, customerCookieClearOptions());
    return { loggedOut: true };
  }
}
