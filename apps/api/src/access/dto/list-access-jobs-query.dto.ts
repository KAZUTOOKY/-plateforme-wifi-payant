import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListAccessJobsQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'PROCESSING', 'SUCCEEDED', 'RETRY', 'FAILED', 'DEAD_LETTER'])
  status?: 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'RETRY' | 'FAILED' | 'DEAD_LETTER';

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
