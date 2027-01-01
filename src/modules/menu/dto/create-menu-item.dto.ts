import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

/** Where a new dish is sold: one menu, at one price. */
export class MenuPlacementDto {
  @ApiProperty({ description: 'Menu ID (UUID)' })
  @IsUUID()
  menuId: string;

  @ApiProperty({ description: 'Price of the dish in this menu (FCFA)', example: 5000 })
  @IsInt()
  @Min(0)
  price: number;

  @ApiPropertyOptional({
    description: 'Temporarily unavailable in this menu when false',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}

export class CreateMenuItemDto {
  @ApiProperty({
    description: 'Menu item name',
    example: 'Margherita',
  })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({
    description: 'Menu category ID (UUID)',
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  })
  @IsNotEmpty()
  @IsUUID()
  categoryId: string;

  @ApiPropertyOptional({
    description:
      'Menus the new dish is sold in, each at its own price. Omit it (and `price`) to create a catalog-only dish.',
    type: [MenuPlacementDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MenuPlacementDto)
  menus?: MenuPlacementDto[];

  /**
   * @deprecated Shortcut for older apps: the dish's price in the DEFAULT
   * menu (it is added to it). Prefer `menus` / PUT menus/:id/entries.
   */
  @ApiPropertyOptional({
    description: 'Deprecated: price in the default menu (FCFA). Prefer `menus`.',
    example: 5000,
    deprecated: true,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  price?: number;

  @ApiPropertyOptional({
    description: 'Unit label (e.g. "500 g", "1 kg", "Plat", "Suppl.")',
    example: 'Plat',
  })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiPropertyOptional({
    description: 'Short description of the dish',
    example: 'Tomate, mozzarella, basilic',
  })
  @IsOptional()
  @IsString()
  description?: string;

  /** @deprecated Shortcut for older apps: availability in the DEFAULT menu. */
  @ApiPropertyOptional({
    description: 'Deprecated: availability in the default menu. Prefer `menus`.',
    example: true,
    deprecated: true,
  })
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @ApiPropertyOptional({
    description: 'Display order within its category (ascending)',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @ApiPropertyOptional({
    description: 'Linked stock item ID (UUID) — omit/null if this dish is not stock-tracked',
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  })
  @IsOptional()
  @IsUUID()
  stockItemId?: string;

  @ApiPropertyOptional({
    description:
      'Create (or reuse, if one has the same name) a stock item for this dish and link it. Ignored when stockItemId is given or the dish is already linked.',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  trackStock?: boolean;

  @ApiPropertyOptional({
    description: 'Quantity of the linked stock item consumed per sale of this dish',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @IsNumber()
  @Min(0.001)
  stockQuantityPerSale?: number;

  @ApiPropertyOptional({
    description:
      'Volume served per sale in cl (baby, glass) for a stock item that has a bottle volume. Overrides stockQuantityPerSale. null = none.',
    example: 2,
    nullable: true,
  })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  stockServingCl?: number | null;

  @ApiPropertyOptional({
    description:
      "Department overriding the category's one (e.g. a cocktail made in the kitchen). null = same as the category.",
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;
}
