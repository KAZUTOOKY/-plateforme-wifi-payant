import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AdminRole, PlanStatus } from '@prisma/client';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreatePlanDto } from './dto/create-plan.dto';
import { ListPlansQueryDto } from './dto/list-plans-query.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { UpdatePlanStatusDto } from './dto/update-plan-status.dto';
import { PlansService } from './plans.service';

const planStatuses: Record<UpdatePlanStatusDto['status'], PlanStatus> = {
  DRAFT: PlanStatus.DRAFT,
  ACTIVE: PlanStatus.ACTIVE,
  INACTIVE: PlanStatus.INACTIVE,
  ARCHIVED: PlanStatus.ARCHIVED,
};

@Controller('admin/plans')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminPlansController {
  constructor(@Inject(PlansService) private readonly plans: PlansService) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: ListPlansQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListPlansQueryDto,
  ) {
    return this.plans.listAdmin(query);
  }

  @Post()
  create(
    @Body(new ValidationPipe({ expectedType: CreatePlanDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CreatePlanDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.plans.create(input, request.user.sub);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) planId: string) {
    return this.plans.getAdmin(planId);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) planId: string,
    @Body(new ValidationPipe({ expectedType: UpdatePlanDto, whitelist: true, forbidNonWhitelisted: true }))
    input: UpdatePlanDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.plans.update(planId, input, request.user.sub);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', new ParseUUIDPipe()) planId: string,
    @Body(new ValidationPipe({ expectedType: UpdatePlanStatusDto, whitelist: true, forbidNonWhitelisted: true }))
    input: UpdatePlanStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.plans.updateStatus(planId, planStatuses[input.status], request.user.sub);
  }

  @Post(':id/duplicate')
  duplicate(
    @Param('id', new ParseUUIDPipe()) planId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.plans.duplicate(planId, request.user.sub);
  }
}
