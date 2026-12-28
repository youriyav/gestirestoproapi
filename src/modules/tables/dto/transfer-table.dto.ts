import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class TransferTableDto {
  @ApiProperty({ description: 'Table the customer moves to' })
  @IsUUID()
  targetTableId: string;

  @ApiPropertyOptional({ description: 'Confirmed: add to the order already on the target table' })
  @IsOptional()
  @IsBoolean()
  merge?: boolean;
}
