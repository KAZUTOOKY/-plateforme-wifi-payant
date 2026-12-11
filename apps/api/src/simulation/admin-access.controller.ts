import {
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { RevokeAccessDto } from './dto/revoke-access.dto';
import { SimulationService } from './simulation.service';

@Controller('admin/access')
@UseGuards(AccessTokenGuard, RolesGuard)
export class AdminAccessController {
  constructor(
    @Inject(SimulationService) private readonly simulation: SimulationService,
  ) {}

  @Post(':accessPassId/revoke')
  @Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
  revoke(
    @Param('accessPassId', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({
      expectedType: RevokeAccessDto,
      whitelist: true,
      forbidNonWhitelisted: true,
    }))
    input: RevokeAccessDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.simulation.revoke(
      accessPassId,
      request.user.sub,
      input.reason,
    );
  }
}
