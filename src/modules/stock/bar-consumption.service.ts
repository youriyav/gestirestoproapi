import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import type { MenuItem } from '../menu/entities/menu-item.entity';
import type { StockDeduction } from './stock.service';
import { StockItemKind } from '@shared/enums/stock-item-kind';
import { roundQuantity, toStockQuantity } from '@shared/utils/units';

type SoldItem = Pick<MenuItem, 'id' | 'stockItemId' | 'stockQuantityPerSale'>;

/**
 * Ce qu'une unité vendue d'un article sort de la dotation du caissier : son
 * produit lié, ou les produits finis de sa recette (cocktails). Les ingrédients
 * de cuisine ne sont pas ici : ils sortent du stock central (RecipeConsumptionService).
 */
@Injectable()
export class BarConsumptionService {
  constructor(
    @InjectRepository(RecipeIngredient)
    private readonly ingredientRepository: Repository<RecipeIngredient>,
    @InjectRepository(RecipePortion)
    private readonly portionRepository: Repository<RecipePortion>,
  ) {}

  /** Sorties par unité vendue, par article. Un article sans sortie est absent. */
  async componentsFor(restaurantId: string, menuItems: SoldItem[]): Promise<Map<string, StockDeduction[]>> {
    const result = new Map<string, StockDeduction[]>();
    const withRecipe: string[] = [];
    for (const item of menuItems) {
      if (item.stockItemId) {
        result.set(item.id, [{ stockItemId: item.stockItemId, quantity: item.stockQuantityPerSale }]);
      } else {
        withRecipe.push(item.id);
      }
    }
    if (withRecipe.length === 0) return result;

    const portions = await this.portionRepository.find({
      where: { restaurantId, menuItemId: In(withRecipe) },
    });
    const portionById = new Map(portions.map((portion) => [portion.menuItemId, portion]));
    const sourceOf = (id: string) => portionById.get(id)?.baseMenuItemId ?? id;
    const lines = await this.ingredientRepository.find({
      where: { restaurantId, menuItemId: In([...new Set(withRecipe.map(sourceOf))]) },
      relations: ['stockItem', 'stockItem.servingMeasure'],
    });

    for (const id of withRecipe) {
      const factor = portionById.get(id)?.factor ?? 1;
      const components = lines.flatMap((line) => {
        if (line.menuItemId !== sourceOf(id) || line.stockItem?.kind !== StockItemKind.FINISHED) return [];
        const quantity = toStockQuantity(line.quantity, line.unit, line.stockItem);
        if (quantity === null) return [];
        return [{ stockItemId: line.stockItemId, quantity: roundQuantity(quantity * factor) }];
      });
      if (components.length > 0) result.set(id, components);
    }
    return result;
  }
}
