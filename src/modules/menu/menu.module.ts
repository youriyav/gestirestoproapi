import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MenuCategory } from './entities/menu-category.entity';
import { MenuItem } from './entities/menu-item.entity';
import { MenuCategoriesController } from './menu-categories.controller';
import { MenuCategoriesService } from './menu-categories.service';
import { MenuItemsController } from './menu-items.controller';
import { MenuItemsService } from './menu-items.service';
import { Menu } from './entities/menu.entity';
import { MenuEntry } from './entities/menu-entry.entity';
import { MenuCategoryLink } from './entities/menu-category-link.entity';
import { MenusController } from './menus.controller';
import { MenusService } from './menus.service';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { StorageModule } from '../storage/storage.module';
import { StockModule } from '../stock/stock.module';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { DepartmentsModule } from '../departments/departments.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MenuCategory,
      MenuItem,
      Menu,
      MenuEntry,
      MenuCategoryLink,
      Emplacement,
      RecipeIngredient,
      RecipePortion,
    ]),
    StorageModule,
    StockModule,
    DepartmentsModule,
  ],
  controllers: [MenuCategoriesController, MenuItemsController, MenusController],
  providers: [MenuCategoriesService, MenuItemsService, MenusService],
  exports: [MenuCategoriesService, MenuItemsService, MenusService],
})
export class MenuModule {}
