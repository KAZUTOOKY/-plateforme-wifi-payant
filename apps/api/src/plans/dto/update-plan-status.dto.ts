import { IsIn } from 'class-validator';

export class UpdatePlanStatusDto {
  @IsIn(['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'])
  status!: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
}
