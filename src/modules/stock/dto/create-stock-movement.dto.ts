import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { StockMovementType } from '@shared/enums/stock-movement-type';

// VENTE is deliberately not accepted here — it can only ever be created
// internally by SalesService's sale-deduction path (see StockService).
const MANUAL_MOVEMENT_TYPES = [
  StockMovementType.RECEPTION,
  StockMovementType.PERTE,
  StockMovementType.AJUSTEMENT,
];

export class CreateStockMovementDto {
  @ApiProperty({
    description: 'Movement type — a downward correction (physical count lower than expected) is PERTE, not AJUSTEMENT',
    enum: MANUAL_MOVEMENT_TYPES,
    example: StockMovementType.RECEPTION,
  })
  @IsIn(MANUAL_MOVEMENT_TYPES)
  type: StockMovementType;

  @ApiProperty({ description: 'Quantity (always positive)', example: 10 })
  @IsNumber()
  @Min(0.001)
  quantity: number;

  @ApiPropertyOptional({ description: 'Optional free-text note', example: 'Livraison fournisseur du lundi' })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  reason?: string;
}
