import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { normalizeLineName } from '@shared/utils/line-name';

export class CreateSaleItemDto {
  @ApiPropertyOptional({ description: 'Menu item ID this line was ordered from, if still known' })
  @IsOptional()
  @IsUUID()
  menuItemId?: string;

  @ApiProperty({ description: 'Item name, snapshotted at print time', example: 'Tawouk' })
  @Transform(normalizeLineName)
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({ description: 'Unit price (FCFA), snapshotted at print time', example: 10000 })
  @IsInt()
  @Min(0)
  unitPrice: number;

  @ApiProperty({ description: 'Quantity', example: 2 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiPropertyOptional({
    description:
      "Off-menu lines only: department picked by the cashier. A menu dish's department is resolved server-side.",
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
