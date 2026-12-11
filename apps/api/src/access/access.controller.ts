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
import { Throttle } from '@nestjs/throttler';
import { CustomerSessionGuard, type CustomerRequest } from '../common/customer-session.guard';
import { assertTrustedWebOrigin } from '../common/trusted-web-origin';
import { AccessManagementService } from './access-management.service';
import { BindDeviceDto } from './dto/bind-device.dto';
import { CustomerHistoryQueryDto } from '../customer/dto/customer-history-query.dto';

@Controller('customer/me/access-passes')
@UseGuards(CustomerSessionGuard)
export class AccessCustomerController {
  constructor(@Inject(AccessManagementService) private readonly access: AccessManagementService) {}

  @Get()
  list(
    @Req() request: CustomerRequest,
    @Query(new ValidationPipe({ expectedType: CustomerHistoryQueryDto, transform: true, whitelist: true, forbidNonWhitelisted: true }))
    query: CustomerHistoryQueryDto,
  ) {
    return this.access.getCustomerPasses(request.customer.id, query.page, query.pageSize);
  }

  @Get(':id')
  get(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
  ) {
    return this.access.getCustomerPass(request.customer.id, accessPassId);
  }

  @Post(':id/bind-device')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  bind(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: BindDeviceDto, whitelist: true, forbidNonWhitelisted: true }))
    input: BindDeviceDto,
  ) {
    assertTrustedWebOrigin(request);
    return this.access.bindDevice(request.customer.id, accessPassId, input);
  }

  @Post(':id/request-connection')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestConnection(
    @Req() request: CustomerRequest,
    @Param('id', new ParseUUIDPipe()) accessPassId: string,
  ) {
    assertTrustedWebOrigin(request);
    return this.access.requestProvisioning(request.customer.id, accessPassId);
  }
}
