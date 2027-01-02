import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { StockItemKind } from '@shared/enums/stock-item-kind';

// Deliberately no `quantityOnHand` field: every stock item is created at 0
// and the operator records a RECEPTION movement for the starting count —
// this keeps "quantityOnHand only ever changes via a movement" true with no
// special case for creation.
export class CreateStockItemDto {
  @ApiProperty({ description: 'Stock item name', example: 'Poulet (cru)' })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({ description: 'Unit label', example: 'kg' })
  @IsNotEmpty()
  @IsString()
  unit: string;

  @ApiPropertyOptional({
    description: 'Kitchen ingredient (used by recipes) or finished product (sold as is)',
    enum: StockItemKind,
    default: StockItemKind.FINISHED,
  })
  @IsOptional()
  @IsIn(Object.values(StockItemKind))
  kind?: StockItemKind;

  @ApiPropertyOptional({ description: 'Alert threshold — below this, the item is "low stock"', example: 5, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  alertThreshold?: number;

  @ApiPropertyOptional({ description: 'Cost per unit (FCFA), for future stock valuation — not used yet', example: 1500 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  costPerUnit?: number;

  @ApiPropertyOptional({
    description: 'Bottle volume in cl (whisky, wine): the item is then counted in bottles. Finished products only.',
    example: 70,
    nullable: true,
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  containerVolumeCl?: number | null;

  @ApiPropertyOptional({
    description: 'Serving measure the bottle is entered and shown in (null = cl). Needs containerVolumeCl.',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  servingMeasureId?: string | null;

  @ApiPropertyOptional({
    description: 'Servings of the measure one bottle gives (18 shots). Needs servingMeasureId.',
    example: 18,
    nullable: true,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(1000)
  servingsPerBottle?: number | null;

  @ApiPropertyOptional({ description: 'Department (Cuisine, Bar…) of the item', nullable: true })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;
}
