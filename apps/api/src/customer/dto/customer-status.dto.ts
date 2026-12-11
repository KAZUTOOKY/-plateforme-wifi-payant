import { CustomerStatus } from '@prisma/client';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class CustomerStatusDto {
  @IsIn([CustomerStatus.ACTIVE, CustomerStatus.SUSPENDED])
  status!: Extract<CustomerStatus, 'ACTIVE' | 'SUSPENDED'>;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
