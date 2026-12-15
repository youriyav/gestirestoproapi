import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';

/**
 * Period of the owner dashboard, as UTC instants (ISO 8601 with "Z"): the
 * phone computes "today from midnight" in its own timezone and sends the
 * matching instants, so phones set to different timezones still agree.
 */
export class QuerySalesStatsDto {
  @ApiProperty({
    description: 'Start of the period, inclusive (ISO 8601)',
    example: '2026-10-05T23:00:00.000Z',
  })
  @IsISO8601()
  from: string;

  @ApiProperty({
    description: 'End of the period, inclusive (ISO 8601)',
    example: '2026-10-06T22:59:59.999Z',
  })
  @IsISO8601()
  to: string;
}
