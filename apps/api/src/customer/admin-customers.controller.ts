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
import { AdminRole } from '@prisma/client';
import { AccessTokenGuard } from '../common/access-token.guard';
import type { AuthenticatedRequest } from '../common/authenticated-request';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CustomerListQueryDto } from './dto/customer-list-query.dto';
import { CustomerNoteDto } from './dto/customer-note.dto';
import { CustomerStatusDto } from './dto/customer-status.dto';
import { CustomerService } from './customer.service';

@Controller('admin/customers')
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)
export class AdminCustomersController {
  constructor(
    @Inject(CustomerService) private readonly customers: CustomerService,
  ) {}

  @Get()
  list(
    @Query(new ValidationPipe({ expectedType: CustomerListQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: CustomerListQueryDto,
  ) {
    return this.customers.listAdminCustomers(query);
  }

  @Get(':id')
  detail(@Param('id', new ParseUUIDPipe()) customerId: string) {
    return this.customers.getAdminCustomer(customerId);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', new ParseUUIDPipe()) customerId: string,
    @Body(new ValidationPipe({ expectedType: CustomerStatusDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CustomerStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.customers.updateStatus(
      customerId,
      input.status,
      input.reason,
      request.user.sub,
    );
  }

  @Post(':id/notes')
  addNote(
    @Param('id', new ParseUUIDPipe()) customerId: string,
    @Body(new ValidationPipe({ expectedType: CustomerNoteDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CustomerNoteDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.customers.addNote(customerId, input.content, request.user.sub);
  }
}
