import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SimulationModule } from '../simulation/simulation.module';
import { AdminCustomersController } from './admin-customers.controller';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';

@Module({
  imports: [PrismaModule, CustomerAuthModule, SimulationModule],
  controllers: [CustomerController, AdminCustomersController],
  providers: [CustomerService, AccessTokenGuard, RolesGuard],
})
export class CustomerModule {}
