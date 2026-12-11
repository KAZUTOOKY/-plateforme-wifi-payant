import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CustomerPhoneDto {
  @IsString()
  @MinLength(7)
  @MaxLength(32)
  phone!: string;
}

export class VerifyCustomerPhoneDto extends CustomerPhoneDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}
