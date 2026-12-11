import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateSimulatedPurchaseDto {
  @IsUUID()
  planId!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  customerIdentifier!: string;
}
