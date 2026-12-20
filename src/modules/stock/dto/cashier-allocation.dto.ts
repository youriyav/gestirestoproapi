import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';

/** Attribution d'un produit de stock à un caissier, ou retour de ce qu'il rend. */
export class CashierAllocationDto {
  @ApiProperty({ description: 'Caissier (user ID)' })
  @IsUUID()
  cashierId: string;

  @ApiProperty({ description: 'Produit de stock (stock item ID)' })
  @IsUUID()
  stockItemId: string;

  @ApiProperty({ description: 'Quantité (toujours positive)', example: 10 })
  @IsNumber()
  @Min(0.001)
  quantity: number;

  @ApiPropertyOptional({ description: 'Note libre', example: 'Service du soir' })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  reason?: string;
}

/** Réinitialisation d'une ligne de dotation : le solde repart au stock central. */
export class CashierResetDto {
  @ApiProperty({ description: 'Caissier (user ID)' })
  @IsUUID()
  cashierId: string;

  @ApiProperty({ description: 'Produit de stock (stock item ID)' })
  @IsUUID()
  stockItemId: string;

  @ApiPropertyOptional({ description: 'Note libre' })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  reason?: string;
}

/** Réinitialisation de toutes les lignes de dotation d'un caissier. */
export class CashierResetAllDto {
  @ApiProperty({ description: 'Caissier (user ID)' })
  @IsUUID()
  cashierId: string;

  @ApiPropertyOptional({ description: 'Note libre' })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  reason?: string;
}

/** Fixe la quantité restante d'une ligne de dotation (l'écart passe par le stock central). */
export class CashierSetQuantityDto {
  @ApiProperty({ description: 'Caissier (user ID)' })
  @IsUUID()
  cashierId: string;

  @ApiProperty({ description: 'Produit de stock (stock item ID)' })
  @IsUUID()
  stockItemId: string;

  @ApiProperty({ description: 'Nouvelle quantité restante (≥ 0)', example: 4 })
  @IsNumber()
  @Min(0)
  quantity: number;

  @ApiPropertyOptional({ description: 'Note libre' })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  reason?: string;
}
