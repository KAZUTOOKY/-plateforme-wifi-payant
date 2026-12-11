import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class SessionEventDto {
  @IsUUID()
  eventId!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  deviceToken!: string;
}
