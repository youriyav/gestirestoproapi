import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsISO8601, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class QueryExpensesDto {
  @ApiPropertyOptional({
    description: 'Filter by calendar day (YYYY-MM-DD)',
    example: '2026-12-10',
  })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({
    description:
      'Start of the period (ISO 8601 instant, inclusive). Used with `to`; takes precedence over `date`.',
    example: '2026-12-09T23:00:00.000Z',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    description: 'End of the period (ISO 8601 instant, inclusive). Used with `from`.',
    example: '2026-12-10T22:59:59.999Z',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'Filter by cashier (user) ID' })
  @IsOptional()
  @IsUUID()
  cashierId?: string;

  @ApiPropertyOptional({ description: 'Page number (1-based)', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ description: 'Number of items per page', default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}
