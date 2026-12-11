import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class AccountingEventDto {
  @IsUUID()
  eventId!: string;

  @IsUUID()
  accessPassId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  routerId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  radiusSessionId!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  trustedDeviceIdentifier!: string;

  @IsInt()
  @Min(0)
  @Max(31_536_000)
  reportedSessionSeconds!: number;

  @IsOptional()
  @IsIn(['START', 'INTERIM', 'STOP'])
  accountingType?: 'START' | 'INTERIM' | 'STOP';
}
