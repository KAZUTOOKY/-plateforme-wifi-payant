import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AdminRole, AccessPassStatus, AccessProvisioningJobStatus } from '@prisma/client';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessManagementService } from './access-management.service';
import { ListAccessJobsQueryDto } from './dto/list-access-jobs-query.dto';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

class AccessListQueryDto {
  @IsOptional()
  @IsIn(['READY', 'DEVICE_BINDING_PENDING', 'PENDING_PROVISIONING', 'PROVISIONING', 'AUTHORIZED', 'ACTIVE', 'PAUSED', 'PROVISIONING_FAILED', 'EXPIRED', 'REVOKED'])
  status?: AccessPassStatus;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}

class AccessActionDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

@Controller('admin')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminAccessController {
  constructor(@Inject(AccessManagementService) private readonly access: AccessManagementService) {}

  @Get('access-passes')
  list(
    @Query(new ValidationPipe({ expectedType: AccessListQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: AccessListQueryDto,
  ) {
    return this.access.listAdmin(query);
  }

  @Get('access-passes/:id')
  get(@Param('id', new ParseUUIDPipe()) accessPassId: string) {
    return this.access.getAdmin(accessPassId);
  }

  @Post('access-passes/:id/suspend')
  suspend(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: AccessActionDto, whitelist: true, forbidNonWhitelisted: true }))
    input: AccessActionDto,
  ) {
    return this.access.suspend(accessPassId, request.user.sub, input.reason);
  }

  @Post('access-passes/:id/revoke')
  revoke(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: AccessActionDto, whitelist: true, forbidNonWhitelisted: true }))
    input: AccessActionDto,
  ) {
    return this.access.revoke(accessPassId, request.user.sub, input.reason);
  }

  @Post('access-passes/:id/reset-device')
  resetDevice(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: AccessActionDto, whitelist: true, forbidNonWhitelisted: true }))
    input: AccessActionDto,
  ) {
    return this.access.resetDeviceBinding(accessPassId, request.user.sub, input.reason);
  }

  @Get('access-jobs')
  jobs(
    @Query(new ValidationPipe({ expectedType: ListAccessJobsQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListAccessJobsQueryDto,
  ) {
    return this.access.listJobs({
      page: query.page,
      pageSize: query.pageSize,
      ...(query.status ? { status: query.status as AccessProvisioningJobStatus } : {}),
    });
  }

  @Post('access-jobs/:id/retry')
  retry(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) jobId: string,
  ) {
    return this.access.retryJob(jobId, request.user.sub);
  }
}
