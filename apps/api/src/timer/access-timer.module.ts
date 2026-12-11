import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AccessTimerService } from './access-timer.service';
import {
  AdminTimerController,
  CustomerTimerController,
  SimulationAccountingController,
} from './access-timer.controller';

@Module({
  imports: [PrismaModule],
  controllers: [CustomerTimerController, SimulationAccountingController, AdminTimerController],
  providers: [AccessTimerService],
  exports: [AccessTimerService],
})
export class AccessTimerModule {}
