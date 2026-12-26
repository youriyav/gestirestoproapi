import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecipeIngredient } from './entities/recipe-ingredient.entity';
import { RecipePortion } from './entities/recipe-portion.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { StockModule } from '../stock/stock.module';
import { RecipesController } from './recipes.controller';
import { RecipesService } from './recipes.service';
import { RecipeConsumptionService } from './recipe-consumption.service';

@Module({
  imports: [TypeOrmModule.forFeature([RecipeIngredient, RecipePortion, MenuItem, StockItem]), StockModule],
  controllers: [RecipesController],
  providers: [RecipesService, RecipeConsumptionService],
  exports: [RecipeConsumptionService],
})
export class RecipesModule {}
