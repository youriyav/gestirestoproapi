import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateMenuItemDto } from './create-menu-item.dto';

/**
 * Catalog fields of a dish. Its menus are managed through PUT/DELETE
 * menus/:id/entries; the deprecated `price` / `isAvailable` still update the
 * default menu, for older apps.
 */
export class UpdateMenuItemDto extends PartialType(
  OmitType(CreateMenuItemDto, ['menus'] as const),
) {}
