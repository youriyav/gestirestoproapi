import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class StockCountLineDto {
  @ApiProperty({ description: 'Produit de stock (stock item ID)' })
  @IsUUID()
  stockItemId: string;

  @ApiProperty({ description: 'Quantité réellement comptée, dans l’unité du produit', example: 9.8 })
  @IsNumber()
  @Min(0)
  countedQuantity: number;
}

export class CreateStockCountDto {
  @ApiPropertyOptional({ example: 'Inventaire de fin de semaine' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @ApiProperty({ type: [StockCountLineDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((line: StockCountLineDto) => line.stockItemId)
  @ValidateNested({ each: true })
  @Type(() => StockCountLineDto)
  lines: StockCountLineDto[];
}
