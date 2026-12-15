import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
} from 'class-validator';

export class CreateMenuCategoryDto {
  @ApiProperty({
    description: 'Category display name',
    example: 'Pizza',
  })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiPropertyOptional({
    description:
      'Unique URL-friendly slug (lowercase, hyphen-separated). Generated from the name when omitted.',
    example: 'pizza',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase, alphanumeric, hyphen-separated',
  })
  slug?: string;

  @ApiPropertyOptional({
    description: 'Emoji icon representing the category',
    example: '🍕',
  })
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({
    description: 'Display order (ascending)',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @ApiPropertyOptional({
    description: 'Menus the category is shown in. Omit it to add the category to every menu.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  menuIds?: string[];

  @ApiPropertyOptional({
    description:
      'Department (Cuisine, Bar…) of the category, inherited by its dishes. null = none.',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;
}
