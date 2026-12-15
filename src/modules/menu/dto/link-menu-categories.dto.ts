import { ApiProperty } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsUUID } from 'class-validator';

/** Existing categories to show in a menu (already-linked ones are ignored). */
export class LinkMenuCategoriesDto {
  @ApiProperty({ description: 'Category IDs (UUID)', type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('all', { each: true })
  categoryIds: string[];
}
