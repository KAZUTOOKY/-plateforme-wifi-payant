import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { CreateSimulatedPurchaseDto } from './dto/create-simulated-purchase.dto';
import { SessionEventDto } from './dto/session-event.dto';
import { SimulationService } from './simulation.service';

class EventIdDto {
  @IsUUID()
  eventId!: string;
}

@Controller('simulation')
export class SimulationController {
  constructor(@Inject(SimulationService) private readonly simulation: SimulationService) {}

  @Post('purchases')
  createPurchase(
    @Body(new ValidationPipe({ expectedType: CreateSimulatedPurchaseDto, whitelist: true, forbidNonWhitelisted: true }))
    input: CreateSimulatedPurchaseDto,
  ) {
    return this.simulation.createPurchase(input);
  }

  @Post('access/:accessPassId/connect')
  connect(
    @Param('accessPassId', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: SessionEventDto, whitelist: true, forbidNonWhitelisted: true }))
    input: SessionEventDto,
  ) {
    return this.simulation.connect(accessPassId, input);
  }

  @Post('access/:accessPassId/disconnect')
  disconnect(
    @Param('accessPassId', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: SessionEventDto, whitelist: true, forbidNonWhitelisted: true }))
    input: SessionEventDto,
  ) {
    return this.simulation.disconnect(accessPassId, input);
  }

  @Post('access/:accessPassId/exhaust')
  exhaust(
    @Param('accessPassId', new ParseUUIDPipe()) accessPassId: string,
    @Body(new ValidationPipe({ expectedType: EventIdDto, whitelist: true, forbidNonWhitelisted: true }))
    input: EventIdDto,
  ) {
    return this.simulation.exhaust(accessPassId, input.eventId);
  }

  @Get('access/:accessPassId')
  status(@Param('accessPassId', new ParseUUIDPipe()) accessPassId: string) {
    return this.simulation.getStatus(accessPassId);
  }
}
