import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateMenuCategoryDto } from './create-menu-category.dto';

/** Catalog fields; a category's menus are managed through PUT/DELETE menus/:id/categories. */
export class UpdateMenuCategoryDto extends PartialType(
  OmitType(CreateMenuCategoryDto, ['menuIds'] as const),
) {}
