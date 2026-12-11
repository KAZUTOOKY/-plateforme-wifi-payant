import {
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
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { ListPaymentsQueryDto } from './dto/list-payments-query.dto';
import { PaymentsService } from './payments.service';

@Controller('admin/payments')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminPaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: ListPaymentsQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: ListPaymentsQueryDto,
  ) {
    return this.payments.listAdmin(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) paymentId: string) {
    return this.payments.getAdmin(paymentId);
  }

  @Post(':id/verify')
  verify(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) paymentId: string,
  ) {
    return this.payments.verifyAdmin(paymentId, request.user.sub);
  }
}
