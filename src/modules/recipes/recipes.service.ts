import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { RecipeIngredient } from './entities/recipe-ingredient.entity';
import { RecipePortion } from './entities/recipe-portion.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { ReplaceRecipeDto } from './dto/replace-recipe.dto';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { convertQuantity, roundQuantity } from '@shared/utils/units';
import { StockItemKind } from '@shared/enums/stock-item-kind';

export interface Recipe {
  menuItemId: string;
  name: string;
  categoryName: string | null;
  /** Plat relié directement à un produit fini : une recette le remplacera. */
  linkedStockItemId: string | null;
  /** Recette reprise d'un autre plat × factor ; `ingredients` est alors le résultat calculé. */
  portionOf: { menuItemId: string; name: string; factor: number } | null;
  ingredients: {
    stockItemId: string;
    name: string;
    stockUnit: string;
    quantity: number;
    unit: string;
  }[];
}

/** Saisie des fiches techniques. La consommation est dans RecipeConsumptionService. */
@Injectable()
export class RecipesService {
  constructor(
    @InjectRepository(RecipeIngredient)
    private readonly ingredientRepository: Repository<RecipeIngredient>,
    @InjectRepository(RecipePortion)
    private readonly portionRepository: Repository<RecipePortion>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectRepository(StockItem)
    private readonly stockItemRepository: Repository<StockItem>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextService,
  ) {}

  /**
   * Les plats de cuisine (ou non classés), avec leur recette. Les boissons — liées
   * à un produit fini ou du département Bar — sont masquées, sauf si elles ont
   * déjà une recette, pour pouvoir la supprimer.
   */
  async findAll(): Promise<Recipe[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const [items, ingredients, portions] = await Promise.all([
      this.menuItemRepository.find({
        where: { restaurantId },
        relations: ['category', 'category.department', 'department'],
        order: { name: 'ASC' },
      }),
      this.ingredientRepository.find({
        where: { restaurantId },
        relations: ['stockItem'],
        order: { createdAt: 'ASC' },
      }),
      this.portionRepository.find({ where: { restaurantId }, relations: ['baseMenuItem'] }),
    ]);
    const withRecipe = new Set([...ingredients, ...portions].map((line) => line.menuItemId));
    return items
      .filter((item) => withRecipe.has(item.id) || this.isKitchenDish(item))
      .map((item) =>
        this.toRecipe(item, ingredients, portions.find((portion) => portion.menuItemId === item.id)),
      );
  }

  async replace(menuItemId: string, dto: ReplaceRecipeDto): Promise<Recipe> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const item = await this.menuItemRepository.findOne({
      where: { id: menuItemId, restaurantId },
      relations: ['category'],
    });
    if (!item) throw new NotFoundException('Plat introuvable.');
    if (dto.portionOf) return this.replaceWithPortion(item, dto);

    const stockItems = dto.ingredients.length
      ? await this.stockItemRepository.find({
          where: { id: In(dto.ingredients.map((line) => line.stockItemId)), restaurantId },
        })
      : [];
    const stockById = new Map(stockItems.map((stockItem) => [stockItem.id, stockItem]));
    for (const line of dto.ingredients) {
      const stockItem = stockById.get(line.stockItemId);
      if (!stockItem) throw new NotFoundException('Produit de stock introuvable.');
      if (stockItem.kind !== StockItemKind.INGREDIENT) {
        throw new BadRequestException(`« ${stockItem.name} » n'est pas un ingrédient de cuisine.`);
      }
      if (convertQuantity(line.quantity, line.unit, stockItem.unit) === null) {
        throw new BadRequestException(
          `« ${stockItem.name} » est suivi en ${stockItem.unit} : l'unité « ${line.unit} » n'est pas compatible.`,
        );
      }
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RecipeIngredient);
      await repo.delete({ restaurantId, menuItemId });
      await manager.getRepository(RecipePortion).delete({ restaurantId, menuItemId });
      if (dto.ingredients.length === 0) return [];
      // Recette et lien direct sont exclusifs, sinon le plat serait décompté deux fois.
      await manager.getRepository(MenuItem).update({ id: menuItemId, restaurantId }, { stockItemId: null });
      item.stockItemId = null;
      return repo.save(
        dto.ingredients.map((line) => repo.create({ ...line, restaurantId, menuItemId })),
      );
    });

    return this.toRecipe(
      item,
      saved.map((line) => ({ ...line, stockItem: stockById.get(line.stockItemId)! })),
    );
  }

  /** Le plat reprend la recette d'un autre : la sienne est effacée. */
  private async replaceWithPortion(item: MenuItem, dto: ReplaceRecipeDto): Promise<Recipe> {
    const restaurantId = item.restaurantId;
    const { menuItemId: baseId, factor } = dto.portionOf!;
    if (dto.ingredients.length > 0) {
      throw new BadRequestException('Une portion reprend la recette de sa base : aucun ingrédient propre.');
    }
    if (baseId === item.id) {
      throw new BadRequestException("Un plat ne peut pas être une portion de lui-même.");
    }
    const base = await this.menuItemRepository.findOne({ where: { id: baseId, restaurantId } });
    if (!base) throw new NotFoundException('Plat de base introuvable.');

    // Sans ingrédient propre : couvre aussi une base qui serait elle-même une portion.
    const ingredients = await this.ingredientRepository.find({
      where: { restaurantId, menuItemId: baseId },
      relations: ['stockItem'],
    });
    if (ingredients.length === 0) {
      throw new BadRequestException(`« ${base.name} » n'a pas de recette propre : créez-la d'abord.`);
    }
    const dependents = await this.portionRepository.find({
      where: { restaurantId, baseMenuItemId: item.id },
      relations: ['menuItem'],
    });
    if (dependents.some((portion) => portion.menuItem)) {
      throw new BadRequestException('Ce plat sert de base à des portions : il garde sa propre recette.');
    }

    const portion = await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RecipeIngredient).delete({ restaurantId, menuItemId: item.id });
      const repo = manager.getRepository(RecipePortion);
      await repo.delete({ restaurantId, menuItemId: item.id });
      await manager.getRepository(MenuItem).update({ id: item.id, restaurantId }, { stockItemId: null });
      return repo.save(repo.create({ restaurantId, menuItemId: item.id, baseMenuItemId: baseId, factor }));
    });
    item.stockItemId = null;
    return this.toRecipe(item, ingredients, { ...portion, baseMenuItem: base });
  }

  private isKitchenDish(item: MenuItem): boolean {
    const department = item.department ?? item.category?.department;
    return !item.stockItemId && department?.name.trim().toLowerCase() !== 'bar';
  }

  private toRecipe(item: MenuItem, ingredients: RecipeIngredient[], portion?: RecipePortion): Recipe {
    const sourceId = portion?.baseMenuItemId ?? item.id;
    const factor = portion?.factor ?? 1;
    return {
      menuItemId: item.id,
      name: item.name,
      categoryName: item.category?.name ?? null,
      linkedStockItemId: item.stockItemId ?? null,
      portionOf: portion
        ? {
            menuItemId: portion.baseMenuItemId,
            name: portion.baseMenuItem?.name ?? 'plat supprimé',
            factor: portion.factor,
          }
        : null,
      ingredients: ingredients
        .filter((line) => line.menuItemId === sourceId && line.stockItem)
        .map((line) => ({
          stockItemId: line.stockItemId,
          name: line.stockItem.name,
          stockUnit: line.stockItem.unit,
          quantity: roundQuantity(line.quantity * factor),
          unit: line.unit,
        })),
    };
  }
}
