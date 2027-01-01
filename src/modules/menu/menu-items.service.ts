import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { MenuItem } from './entities/menu-item.entity';
import { MenuCategory } from './entities/menu-category.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { MinioService } from '@modules/storage/minio.service';
import { StockService } from '@modules/stock/stock.service';
import { StockItem } from '@modules/stock/entities/stock-item.entity';
import { BarConsumptionService } from '@modules/stock/bar-consumption.service';
import { StockDeduction } from '@modules/stock/stock.service';
import { roundQuantity, wholeMeasures } from '@shared/utils/units';
import { StockItemKind } from '@shared/enums/stock-item-kind';
import { MENU_IMAGE_UPLOAD_PATH } from './menu.constants';
import { CatalogPrice, MenuPlacement, MenusService } from './menus.service';
import { DepartmentsService } from '@modules/departments/departments.service';

/**
 * A dish as returned by the dish API: catalog fields, plus — read-only — its
 * price/availability in the default menu (see MenusService.findCatalogPrices).
 * Prices are set per menu through the menus API.
 */
export type CatalogMenuItem = MenuItem &
  CatalogPrice & {
    /** Sorties de dotation par unité vendue, pour le calcul hors ligne de la caisse. */
    barComponents?: StockDeduction[];
  };

const NOT_IN_ANY_MENU: CatalogPrice = { price: 0, isAvailable: false };

@Injectable()
export class MenuItemsService extends TenantScopedBaseService<MenuItem> {
  private readonly logger = new Logger(MenuItemsService.name);

  constructor(
    @InjectRepository(MenuItem)
    private readonly itemRepository: Repository<MenuItem>,
    @InjectRepository(MenuCategory)
    private readonly categoryRepository: Repository<MenuCategory>,
    @InjectRepository(RecipeIngredient)
    private readonly recipeRepository: Repository<RecipeIngredient>,
    @InjectRepository(RecipePortion)
    private readonly portionRepository: Repository<RecipePortion>,
    private readonly minioService: MinioService,
    private readonly stockService: StockService,
    private readonly menusService: MenusService,
    private readonly departmentsService: DepartmentsService,
    private readonly barConsumptionService: BarConsumptionService,
    tenantContext: TenantContextService,
  ) {
    super(itemRepository, tenantContext);
  }

  async findAllAdmin(): Promise<CatalogMenuItem[]> {
    const [items, prices] = await Promise.all([
      this.findAllScoped(undefined, { relations: ['category'], order: { order: 'ASC' } }),
      this.menusService.findCatalogPrices(),
    ]);
    const components = await this.barConsumptionService.componentsFor(
      this.tenantContext.getRestaurantIdOrThrow(),
      items,
    );
    return items.map((item) => ({
      ...item,
      ...(prices.get(item.id) ?? NOT_IN_ANY_MENU),
      barComponents: components.get(item.id) ?? [],
    }));
  }

  async findOne(id: string): Promise<CatalogMenuItem> {
    return this.findCatalogItemOrFail(id);
  }

  /**
   * Creates the dish and puts it in `menus` (each at its own price). The
   * deprecated `price` / `isAvailable` (older apps) put it in the default
   * menu instead; with neither, the dish is in no menu yet.
   */
  async create(createMenuItemDto: CreateMenuItemDto): Promise<CatalogMenuItem> {
    const category = await this.categoryRepository.findOne({
      where: {
        id: createMenuItemDto.categoryId,
        restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
      } as FindOptionsWhere<MenuCategory>,
    });

    if (!category) {
      throw new NotFoundException(`Category with ID ${createMenuItemDto.categoryId} not found`);
    }

    const linked = createMenuItemDto.stockItemId
      ? await this.assertFinishedProduct(createMenuItemDto.stockItemId)
      : null;
    const servingQuantity = this.servingQuantity(createMenuItemDto.stockServingCl, linked);
    if (createMenuItemDto.departmentId) {
      await this.departmentsService.assertBelongsToRestaurant(createMenuItemDto.departmentId);
    }

    const { menus, price, isAvailable, trackStock, ...catalog } = createMenuItemDto;
    if (servingQuantity !== null) catalog.stockQuantityPerSale = servingQuantity;
    if (trackStock && !catalog.stockItemId) {
      catalog.stockItemId = (await this.stockService.findOrCreateByName(catalog.name)).id;
    }
    // Menus are checked before the dish exists, so a bad menu id leaves nothing behind.
    if (menus) {
      await this.menusService.assertMenusExist(menus.map((placement) => placement.menuId));
    }
    const placements: MenuPlacement[] =
      menus ??
      (price !== undefined
        ? [{ menuId: (await this.menusService.getOrCreateDefault()).id, price, isAvailable }]
        : []);

    const saved = await this.saveScoped(catalog);
    await this.menusService.placeNewItem(saved, placements);
    return this.findCatalogItemOrFail(saved.id);
  }

  async update(id: string, updateMenuItemDto: UpdateMenuItemDto): Promise<CatalogMenuItem> {
    const item = await this.findWithCategoryOrFail(id);

    if (updateMenuItemDto.categoryId && updateMenuItemDto.categoryId !== item.categoryId) {
      const category = await this.categoryRepository.findOne({
        where: {
          id: updateMenuItemDto.categoryId,
          restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
        } as FindOptionsWhere<MenuCategory>,
      });

      if (!category) {
        throw new NotFoundException(`Category with ID ${updateMenuItemDto.categoryId} not found`);
      }
    }

    // Un plat à recette ne peut pas en plus être relié à un produit fini.
    if (
      (updateMenuItemDto.stockItemId || updateMenuItemDto.trackStock) &&
      (await this.hasRecipe(item.restaurantId, id))
    ) {
      throw new ConflictException(
        'Ce plat a une recette : retirez-la (page Recettes) avant de le relier à un produit de stock.',
      );
    }

    // Without this, a menu item could reference another restaurant's stock
    // item by guessing a UUID — findOneScopedOrFail 404s if it's not this
    // tenant's. Skipped when the field is absent or explicitly cleared.
    // An unchanged link is left alone, so editing the dish never fails on it.
    if (updateMenuItemDto.stockItemId && updateMenuItemDto.stockItemId !== item.stockItemId) {
      await this.assertFinishedProduct(updateMenuItemDto.stockItemId);
    }
    const serving = await this.resolveServing(item, updateMenuItemDto);
    // Same for a department: never another restaurant's. null clears it.
    if (updateMenuItemDto.departmentId) {
      await this.departmentsService.assertBelongsToRestaurant(updateMenuItemDto.departmentId);
    }

    const { price, isAvailable, trackStock, ...catalog } = updateMenuItemDto;
    Object.assign(catalog, serving);
    if (trackStock && !catalog.stockItemId && !item.stockItemId) {
      catalog.stockItemId = (await this.stockService.findOrCreateByName(catalog.name ?? item.name)).id;
    }
    if (Object.keys(catalog).length > 0) {
      await this.updateScoped(id, catalog);
    }
    const categoryId = catalog.categoryId ?? item.categoryId;
    if (categoryId !== item.categoryId) {
      // Keep "a dish in a menu has its category in that menu".
      await this.menusService.linkCategoryWhereItemIs(id, categoryId);
    }
    if (price !== undefined || isAvailable !== undefined) {
      // Deprecated shortcut (older apps): applies to the default menu.
      await this.menusService.setDefaultMenuValues(
        { id, categoryId, order: catalog.order ?? item.order },
        { price, isAvailable },
      );
    }
    return this.findCatalogItemOrFail(id);
  }

  async remove(id: string): Promise<void> {
    const item = await this.findWithCategoryOrFail(id);

    if (item.imageObjectKey) {
      await this.deleteImageObject(item.restaurantId, item.imageObjectKey);
    }

    await this.softDeleteScoped(id);
  }

  async uploadImage(id: string, file: Express.Multer.File): Promise<CatalogMenuItem> {
    const item = await this.findWithCategoryOrFail(id);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    if (item.imageObjectKey) {
      await this.deleteImageObject(restaurantId, item.imageObjectKey);
    }

    const result = await this.minioService.uploadFile(restaurantId, file, MENU_IMAGE_UPLOAD_PATH);

    item.imageUrl = result.url;
    item.imageObjectKey = result.objectKey;
    await this.itemRepository.save(item);
    return this.findCatalogItemOrFail(id);
  }

  /** Its own recipe, or a portion of another dish's. */
  private async hasRecipe(restaurantId: string, menuItemId: string): Promise<boolean> {
    const where = { restaurantId, menuItemId };
    return (
      (await this.recipeRepository.count({ where })) > 0 ||
      (await this.portionRepository.count({ where })) > 0
    );
  }

  /** 404 if it isn't this restaurant's; kitchen ingredients go through recipes. */
  private async assertFinishedProduct(stockItemId: string): Promise<StockItem> {
    const stockItem = await this.stockService.findOneScopedOrFail(stockItemId);
    if (stockItem?.kind === StockItemKind.INGREDIENT) {
      throw new ConflictException(
        'Un ingrédient de cuisine ne se lie pas directement à un plat : utilisez la page Recettes.',
      );
    }
    return stockItem;
  }

  /** La quantité de stock d'une dose, ou null sans dose. */
  private servingQuantity(servingCl: number | null | undefined, stockItem: StockItem | null): number | null {
    if (!servingCl) return null;
    if (!stockItem?.containerVolumeCl) {
      throw new BadRequestException(
        'Pour vendre en dose, reliez une bouteille dont la contenance est renseignée (page Stock).',
      );
    }
    // Bouteille comptée en mesures : « 1 shot » sort exactement 1/18, pas 3,89/70.
    const perBottle = stockItem.servingMeasureId ? stockItem.servingsPerBottle : null;
    const count = perBottle ? wholeMeasures(servingCl, stockItem.containerVolumeCl, perBottle) : null;
    return roundQuantity(count ? count / perBottle! : servingCl / stockItem.containerVolumeCl);
  }

  /**
   * Champs de dose à écrire à la modification. Une dose enregistrée prime sur la
   * quantité envoyée : une app qui ignore les doses ne l'écrase pas.
   */
  private async resolveServing(
    item: MenuItem,
    dto: UpdateMenuItemDto,
  ): Promise<{ stockServingCl?: number | null; stockQuantityPerSale?: number }> {
    const stockItemId = dto.stockItemId !== undefined ? dto.stockItemId : item.stockItemId;
    const stored = item.stockServingCl ?? null;
    const wanted = dto.stockServingCl !== undefined ? dto.stockServingCl : stored;
    const cleared = { stockServingCl: null, stockQuantityPerSale: dto.stockQuantityPerSale ?? 1 };

    if (!wanted) {
      if (!stored) return {};
      return cleared;
    }
    if (!stockItemId) {
      if (dto.stockServingCl) this.servingQuantity(wanted, null);
      return cleared;
    }
    const stockItem = await this.stockService.findOneScopedOrFail(stockItemId);
    // Produit remplacé par un autre sans contenance, sans nouvelle dose : la dose disparaît.
    if (dto.stockServingCl === undefined && !stockItem.containerVolumeCl) return cleared;
    return { stockServingCl: wanted, stockQuantityPerSale: this.servingQuantity(wanted, stockItem)! };
  }

  private async findCatalogItemOrFail(id: string): Promise<CatalogMenuItem> {
    const [item, prices] = await Promise.all([
      this.findWithCategoryOrFail(id),
      this.menusService.findCatalogPrices([id]),
    ]);
    return { ...item, ...(prices.get(id) ?? NOT_IN_ANY_MENU) };
  }

  /**
   * findOneScopedOrFail() doesn't support relations, so this goes through the
   * protected scope() helper directly — still funneled through
   * getRestaurantIdOrThrow(), just not via the named *Scoped wrapper.
   */
  private async findWithCategoryOrFail(id: string): Promise<MenuItem> {
    const item = await this.itemRepository.findOne({
      where: { id, ...this.scope() } as FindOptionsWhere<MenuItem>,
      relations: ['category'],
    });

    if (!item) {
      throw new NotFoundException(`Menu item with ID ${id} not found`);
    }

    return item;
  }

  private async deleteImageObject(restaurantId: string, objectKey: string): Promise<void> {
    try {
      await this.minioService.deleteFile(restaurantId, objectKey);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to delete MinIO object ${objectKey}: ${message}`);
    }
  }
}
