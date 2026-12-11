import { IsString, MaxLength, MinLength } from 'class-validator';

export class CustomerNoteDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  content!: string;
}
