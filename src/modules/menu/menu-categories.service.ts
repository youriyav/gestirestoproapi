import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MenuCategory } from './entities/menu-category.entity';
import { MenuItem } from './entities/menu-item.entity';
import { CreateMenuCategoryDto } from './dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from './dto/update-menu-category.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { slugify } from '@shared/utils/slugify';
import { MenusService } from './menus.service';
import { DepartmentsService } from '@modules/departments/departments.service';

@Injectable()
export class MenuCategoriesService extends TenantScopedBaseService<MenuCategory> {
  constructor(
    @InjectRepository(MenuCategory)
    private readonly categoryRepository: Repository<MenuCategory>,
    @InjectRepository(MenuItem)
    private readonly itemRepository: Repository<MenuItem>,
    private readonly menusService: MenusService,
    private readonly departmentsService: DepartmentsService,
    tenantContext: TenantContextService,
  ) {
    super(categoryRepository, tenantContext);
  }

  async findAll(): Promise<MenuCategory[]> {
    return this.findAllScoped(undefined, { order: { order: 'ASC' } });
  }

  async findOne(id: string): Promise<MenuCategory> {
    return this.findOneScopedOrFail(id);
  }

  /**
   * Creates the category in `menuIds`, or in every menu when omitted. The
   * slug comes from `slug`, or from the name when omitted (e.g. mobile app);
   * when taken, a numeric suffix is added ("bieres-2") instead of failing —
   * two menus can each have their own "Bières".
   */
  async create(createMenuCategoryDto: CreateMenuCategoryDto): Promise<MenuCategory> {
    const { menuIds, ...data } = createMenuCategoryDto;
    // Menus are checked before the category exists, so a bad id leaves nothing behind.
    const targetMenuIds = await this.menusService.resolveTargetMenuIds(menuIds);
    if (data.departmentId) {
      await this.departmentsService.assertBelongsToRestaurant(data.departmentId);
    }

    const category = await this.saveScoped({
      ...data,
      slug: await this.findAvailableSlug(data.slug || data.name),
    });

    await this.menusService.linkCategoryToMenus(category.id, targetMenuIds);
    return category;
  }

  async update(id: string, updateMenuCategoryDto: UpdateMenuCategoryDto): Promise<MenuCategory> {
    const category = await this.findOneScopedOrFail(id);
    if (updateMenuCategoryDto.departmentId) {
      await this.departmentsService.assertBelongsToRestaurant(updateMenuCategoryDto.departmentId);
    }

    // A new slug that's taken gets a numeric suffix too, rather than a 409.
    const { slug } = updateMenuCategoryDto;
    if (slug && slug !== category.slug) {
      return this.updateScoped(id, {
        ...updateMenuCategoryDto,
        slug: await this.findAvailableSlug(slug),
      });
    }

    return this.updateScoped(id, updateMenuCategoryDto);
  }

  async remove(id: string): Promise<void> {
    const category = await this.findOneScopedOrFail(id);
    const itemCount = await this.itemRepository.count({
      where: { categoryId: id, restaurantId: category.restaurantId },
    });

    if (itemCount > 0) {
      throw new ConflictException(
        'Cannot delete a category that still has menu items. Move or delete its items first.',
      );
    }

    await this.softDeleteScoped(id);
    await this.menusService.removeCategoryLinks(id);
  }

  /**
   * Soft-deleted categories count: the (restaurant_id, slug) unique
   * constraint still covers them.
   */
  private async isSlugTaken(slug: string): Promise<boolean> {
    const existing = await this.categoryRepository.findOne({
      where: { slug, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      withDeleted: true,
    });
    return !!existing;
  }

  /** "Bières" / "bieres" → "bieres", or "bieres-2", "bieres-3"… when taken. */
  private async findAvailableSlug(source: string): Promise<string> {
    const base = slugify(source) || 'categorie';
    let candidate = base;
    let suffix = 2;
    while (await this.isSlugTaken(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }
}
