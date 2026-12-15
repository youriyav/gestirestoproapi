import { ResolvedMenuCategory, ResolvedMenuItem } from '@modules/menu/menus.service';

/** Only what the public menu page needs — never the raw entity (no restaurantId/audit columns). */
export interface PublicMenuCategoryResponse {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  order: number;
}

export interface PublicMenuItemResponse {
  id: string;
  name: string;
  categoryId: string;
  price: number;
  unit: string | null;
  description: string | null;
  imageUrl: string | null;
  order: number;
}

export function toPublicMenuCategoryResponse(
  category: Omit<ResolvedMenuCategory, 'items'>,
): PublicMenuCategoryResponse {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    icon: category.icon,
    order: category.order,
  };
}

/** `price` is the price in the menu being shown (the room's, or the default menu). */
export function toPublicMenuItemResponse(item: ResolvedMenuItem): PublicMenuItemResponse {
  return {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    price: item.price,
    unit: item.unit,
    description: item.description,
    imageUrl: item.imageUrl,
    order: item.order,
  };
}
