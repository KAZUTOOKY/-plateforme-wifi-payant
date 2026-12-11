import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const MAX_INT = 2_147_483_647;

export class PlanFieldsDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(500)
  shortDescription?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(5_000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(48)
  icon?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  price?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['XOF'])
  currency?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  durationSeconds?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(596_523)
  durationHours?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(59)
  durationMinutes?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(59)
  durationSecondsRemainder?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  validitySeconds?: number | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(525_600)
  validityAmount?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['HOURS', 'DAYS'])
  validityUnit?: 'HOURS' | 'DAYS';

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['PAYMENT_CONFIRMED', 'FIRST_CONNECTION'])
  validityStartRule?: 'PAYMENT_CONFIRMED' | 'FIRST_CONNECTION';

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  downloadSpeedLimitKbps?: number | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  uploadSpeedLimitKbps?: number | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,18}$/)
  dataQuotaBytes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  conditions?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INT)
  displayOrder?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  featured?: boolean;
}

export class CreatePlanDto extends PlanFieldsDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  override name = '';

  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  override price = 0;
}
