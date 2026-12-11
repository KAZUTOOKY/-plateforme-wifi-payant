import {
  Body,
  Controller,
  Inject,
  Get,
  Post,
  Req,
  Res,
  ValidationPipe,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { AdminRole } from '@prisma/client';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { assertTrustedWebOrigin } from '../common/trusted-web-origin';
import { AuthService } from './auth.service';
import { CreateAdminDto } from './dto/create-admin.dto';
import { LoginDto } from './dto/login.dto';

const REFRESH_COOKIE = 'wifi_refresh';
const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/auth',
  maxAge: 7 * 24 * 60 * 60 * 1000,
});

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async login(
    @Body(new ValidationPipe({ expectedType: LoginDto, whitelist: true, forbidNonWhitelisted: true })) input: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(input.email, input.password);
    response.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions());
    return { accessToken: result.accessToken, admin: result.admin };
  }

  @Post('refresh')
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertTrustedWebOrigin(request);
    const result = await this.auth.refresh(request.cookies?.[REFRESH_COOKIE]);
    response.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions());
    return { accessToken: result.accessToken, admin: result.admin };
  }

  @Post('logout')
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertTrustedWebOrigin(request);
    await this.auth.logout(request.cookies?.[REFRESH_COOKIE]);
    response.clearCookie(REFRESH_COOKIE, cookieOptions());
    return { loggedOut: true };
  }

  @Get('me')
  @UseGuards(AccessTokenGuard)
  me(@Req() request: AuthenticatedRequest) {
    return { id: request.user.sub, email: request.user.email, role: request.user.role };
  }

  @Post('admins')
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN)
  createAdmin(
    @Body(new ValidationPipe({ expectedType: CreateAdminDto, whitelist: true, forbidNonWhitelisted: true })) input: CreateAdminDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.auth.createAdmin(input, request.user.sub);
  }
}
