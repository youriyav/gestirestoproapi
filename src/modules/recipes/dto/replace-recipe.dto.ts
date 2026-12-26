import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class RecipeIngredientDto {
  @ApiProperty({ description: 'Produit de stock (stock item ID)' })
  @IsUUID()
  stockItemId: string;

  @ApiProperty({ description: 'Quantité pour une portion', example: 150 })
  @IsNumber()
  @Min(0.000001)
  quantity: number;

  @ApiProperty({ description: 'Unité de la quantité (g, kg, ml, cl, L, ou celle du produit)', example: 'g' })
  @IsString()
  @IsNotEmpty()
  unit: string;
}

export class PortionOfDto {
  @ApiProperty({ description: 'Plat dont on reprend la recette (menu item ID)' })
  @IsUUID()
  menuItemId: string;

  @ApiProperty({ description: 'Coefficient appliqué à sa recette', example: 0.5 })
  @IsNumber()
  @Min(0.0001)
  @Max(1000)
  factor: number;
}

export class ReplaceRecipeDto {
  @ApiProperty({ type: [RecipeIngredientDto], description: 'Liste complète ; vide = plus de recette' })
  @IsArray()
  @ArrayUnique((line: RecipeIngredientDto) => line.stockItemId)
  @ValidateNested({ each: true })
  @Type(() => RecipeIngredientDto)
  ingredients: RecipeIngredientDto[];

  @ApiPropertyOptional({ type: PortionOfDto, description: 'Portion d’un autre plat ; `ingredients` doit alors être vide' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PortionOfDto)
  portionOf?: PortionOfDto;
}
