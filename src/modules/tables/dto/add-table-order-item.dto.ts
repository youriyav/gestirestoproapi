import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { normalizeLineName } from '@shared/utils/line-name';

/** Longest name accepted for an order line (off-menu lines are typed in by the cashier). */
export const ORDER_LINE_NAME_MAX_LENGTH = 100;

export class AddTableOrderItemDto {
  @ApiProperty({
    description: 'Mobile offline-queue idempotency key',
    example: 'orderitem-<tableId>-<timestamp>',
  })
  @IsNotEmpty()
  @IsString()
  clientId: string;

  @ApiPropertyOptional({
    description:
      'Menu item ID this line was ordered from. Absent for an off-menu line typed in by the cashier.',
  })
  @IsOptional()
  @IsUUID()
  menuItemId?: string;

  @ApiProperty({ description: 'Item name, snapshotted at add time', example: 'Tawouk' })
  @Transform(normalizeLineName)
  @IsNotEmpty()
  @IsString()
  @MaxLength(ORDER_LINE_NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ description: 'Unit price (FCFA), snapshotted at add time', example: 10000 })
  @IsInt()
  @Min(0)
  unitPrice: number;

  // Negative deltas are legal (decrease/remove a line — see TablesService)
  // in addition to positive ones (add/increase) — only 0 would be a no-op.
  @ApiProperty({
    description:
      'Quantity delta for this event: positive to add/increase, negative to decrease/remove',
    example: 2,
  })
  @IsInt()
  quantity: number;

  @ApiPropertyOptional({
    description:
      'Off-menu lines only: department picked by the cashier (Cuisine, Bar…). Ignored for a menu dish.',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
