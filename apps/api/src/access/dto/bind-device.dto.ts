import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class BindDeviceDto {
  @IsIn(['NETWORK_TOKEN'])
  identityType!: 'NETWORK_TOKEN';

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  @Matches(/^[A-Za-z0-9_.:-]+$/, { message: 'Identifiant d’appareil réseau invalide.' })
  trustedDeviceIdentifier!: string;
}
