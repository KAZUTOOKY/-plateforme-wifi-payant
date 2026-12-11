import { Module } from '@nestjs/common';
import { NETWORK_PROVIDER } from '../network/network-provider';
import { SimulatedNetworkProvider } from '../network/simulated-network.provider';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';
import { AdminAccessController } from './admin-access.controller';
import { SimulationController } from './simulation.controller';
import { SimulationService } from './simulation.service';

@Module({
  controllers: [SimulationController, AdminAccessController],
  providers: [
    SimulationService,
    AccessTokenGuard,
    RolesGuard,
    SimulatedNetworkProvider,
    { provide: NETWORK_PROVIDER, useExisting: SimulatedNetworkProvider },
  ],
  exports: [SimulationService],
})
export class SimulationModule {}
