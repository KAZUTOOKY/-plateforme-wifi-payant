import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AccessTokenGuard } from '../common/access-token.guard';
import { RolesGuard } from '../common/roles.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AccessTokenGuard, RolesGuard],
})
export class AuthModule {}
