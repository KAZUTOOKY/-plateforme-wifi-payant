import {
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
import { AdminRole } from '@prisma/client';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreatePlanDto } from './dto/create-plan.dto';
import { PlansService } from './plans.service';

@Controller('plans')
export class PlansController {
  constructor(@Inject(PlansService) private readonly plans: PlansService) {}

  @Get()
  list() {
    return this.plans.listActive();
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) planId: string) {
    return this.plans.getActive(planId);
  }

  @Post()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
  create(
    @Body(new ValidationPipe({ expectedType: CreatePlanDto, whitelist: true, forbidNonWhitelisted: true })) input: CreatePlanDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.plans.create(input, request.user.sub);
  }
}
