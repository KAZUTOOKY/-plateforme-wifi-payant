import { IsUUID } from 'class-validator';

export class CreateCustomerPurchaseDto {
  @IsUUID()
  planId!: string;
}
