import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { QuerySalesStatsDto } from './query-sales-stats.dto';

/** `departmentId` value selecting the lines sold without any department. */
export const NO_DEPARTMENT_FILTER = 'none';

export class QueryProductStatisticsDto extends QuerySalesStatsDto {
  @ApiPropertyOptional({ description: 'Filter by cashier (user) ID' })
  @IsOptional()
  @IsUUID()
  cashierId?: string;

  @ApiPropertyOptional({
    description: `Department ID snapshotted at sale time, or "${NO_DEPARTMENT_FILTER}"`,
  })
  @IsOptional()
  @ValidateIf((query: QueryProductStatisticsDto) => query.departmentId !== NO_DEPARTMENT_FILTER)
  @IsUUID()
  departmentId?: string;
}
