import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';

export class QueryStockLevelsDto {
  @ApiProperty({ description: 'Start of the chart (ISO 8601)' })
  @IsISO8601()
  from: string;
}
