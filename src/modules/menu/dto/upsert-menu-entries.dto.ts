import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class MenuEntryInputDto {
  @ApiProperty({ description: 'Dish (MenuItem) ID' })
  @IsUUID()
  menuItemId: string;

  @ApiProperty({ description: 'Price of the dish in this menu (FCFA)', example: 9000 })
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

  @ApiPropertyOptional({ description: 'Display order (ascending)', default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}

/** Adds dishes to a menu, or updates them if already in it (matched by menuItemId). */
export class UpsertMenuEntriesDto {
  @ApiProperty({ type: [MenuEntryInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MenuEntryInputDto)
  entries: MenuEntryInputDto[];
}
