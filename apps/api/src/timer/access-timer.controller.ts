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
import { AdminRole } from '@prisma/client';
import { IsInt, IsString, MaxLength, MinLength } from 'class-validator';
import { AccessTokenGuard } from '../common/access-token.guard';
import { CustomerSessionGuard, type CustomerRequest } from '../common/customer-session.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { AccessTimerService } from './access-timer.service';
import { AccountingEventDto } from './dto/accounting-event.dto';

class AdjustmentDto {
  @IsInt()
  seconds!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

@Controller('customer/me/access-passes')
@UseGuards(CustomerSessionGuard)
export class CustomerTimerController {
  constructor(@Inject(AccessTimerService) private readonly timer: AccessTimerService) {}

  @Get(':id/time')
  time(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
  ) {
    return this.timer.getRemainingTime(accessPassId, request.customer.id);
  }
}

@Controller('simulation/accounting')
export class SimulationAccountingController {
  constructor(@Inject(AccessTimerService) private readonly timer: AccessTimerService) {}

  @Post()
  accounting(
    @Body(new ValidationPipe({ expectedType: AccountingEventDto, whitelist: true, forbidNonWhitelisted: true }))
    input: AccountingEventDto,
  ) {
    if (process.env.SIMULATION_MODE !== 'true' || process.env.ACCESS_LIVE_ENABLED === 'true') {
      throw new BadRequestException('Les événements comptables de simulation sont désactivés.');
    }
    const event: AccountingEventInput = {
      eventId: input.eventId,
      accessPassId: input.accessPassId,
      routerId: input.routerId,
      radiusSessionId: input.radiusSessionId,
      trustedDeviceIdentifier: input.trustedDeviceIdentifier,
      reportedSessionSeconds: input.reportedSessionSeconds,
      source: 'SIMULATION',
    };
    if (input.accountingType === 'START') return this.timer.startSession(event);
    if (input.accountingType === 'STOP') return this.timer.pauseSession(event);
    return this.timer.consumeTime(event);
  }
}

interface AccountingEventInput {
  eventId: string;
  accessPassId: string;
  routerId: string;
  radiusSessionId: string;
  trustedDeviceIdentifier: string;
  reportedSessionSeconds: number;
  source: 'SIMULATION';
}

@Controller('admin')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN)
export class AdminTimerController {
  constructor(@Inject(AccessTimerService) private readonly timer: AccessTimerService) {}

  @Get('sessions/timer/stats')
  stats() {
    return this.timer.getAdminSessionStats();
  }

  @Get('sessions/timer')
  sessions() {
    return this.timer.listAdminSessions();
  }

  @Post('access-passes/:id/time-adjustment')
  adjust(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: AdjustmentDto, whitelist: true, forbidNonWhitelisted: true }))
    input: AdjustmentDto,
  ) {
    return this.timer.adminAdjustment(accessPassId, input.seconds, input.reason, request.user.sub);
  }
}
