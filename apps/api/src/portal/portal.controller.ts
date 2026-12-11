import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { PortalContextDto } from './dto/portal-context.dto';
import { PortalService } from './portal.service';

@Controller('portal')
export class PortalController {
  constructor(@Inject(PortalService) private readonly portal: PortalService) {}

  @Get('config')
  getPublicConfiguration() {
    return this.portal.getPublicConfiguration();
  }

  @Post('context')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  captureContext(
    @Body(new ValidationPipe({
      expectedType: PortalContextDto,
      whitelist: true,
      forbidNonWhitelisted: true,
    }))
    input: PortalContextDto,
  ) {
    return this.portal.captureContext(input);
  }

  @Get('admin-config')
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
  getAdminConfiguration() {
    return this.portal.getAdminConfiguration();
  }
}
