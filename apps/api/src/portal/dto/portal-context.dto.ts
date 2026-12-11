import { IsIP, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const SAFE_IDENTIFIER = /^[a-zA-Z0-9._:-]+$/;

export class PortalContextDto {
  @IsOptional()
  @IsString()
  @Matches(SAFE_IDENTIFIER)
  @MaxLength(80)
  networkId?: string;

  @IsOptional()
  @IsString()
  @Matches(SAFE_IDENTIFIER)
  @MaxLength(80)
  routerId?: string;

  @IsOptional()
  @IsIP()
  clientIp?: string;

  @IsOptional()
  @IsString()
  @Matches(SAFE_IDENTIFIER)
  @MaxLength(128)
  sessionId?: string;

  @IsOptional()
  @IsString()
  @Matches(SAFE_IDENTIFIER)
  @MaxLength(128)
  deviceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_048)
  returnUrl?: string;
}
