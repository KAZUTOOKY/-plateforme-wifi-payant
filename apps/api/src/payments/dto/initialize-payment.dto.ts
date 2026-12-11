import { IsIn } from 'class-validator';

export class InitializePaymentDto {
  @IsIn(['ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE'])
  paymentMethod!: 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';
}
