import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';
import { QuerySalesStatsDto } from './query-sales-stats.dto';

/** Dashboard charts: the period, and the one it is compared to (UTC instants). */
export class QuerySalesAnalyticsDto extends QuerySalesStatsDto {
  @ApiProperty({ description: 'Start of the previous period, inclusive (ISO 8601)' })
  @IsISO8601()
  previousFrom: string;

  @ApiProperty({ description: 'End of the previous period, inclusive (ISO 8601)' })
  @IsISO8601()
  previousTo: string;
}
