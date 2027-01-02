import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { CashierStock } from './entities/cashier-stock.entity';
import { CashierStockMovement } from './entities/cashier-stock-movement.entity';
import { CashierStockController } from './cashier-stock.controller';
import { CashierStockService } from './cashier-stock.service';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';
import { StockCount } from './entities/stock-count.entity';
import { StockCountController } from './stock-count.controller';
import { StockCountService } from './stock-count.service';
import { ServingMeasure } from './entities/serving-measure.entity';
import { ServingMeasuresController } from './serving-measures.controller';
import { ServingMeasuresService } from './serving-measures.service';
import { UsersModule } from '@modules/users/users.module';
import { MailModule } from '@modules/mail/mail.module';
import { DepartmentsModule } from '@modules/departments/departments.module';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { BarConsumptionService } from './bar-consumption.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StockItem,
      ServingMeasure,
      StockMovement,
      CashierStock,
      CashierStockMovement,
      StockCount,
      RecipeIngredient,
      RecipePortion,
    ]),
    UsersModule,
    MailModule,
    DepartmentsModule,
  ],
  controllers: [StockController, CashierStockController, StockCountController, ServingMeasuresController],
  providers: [StockService, CashierStockService, StockCountService, BarConsumptionService, ServingMeasuresService],
  exports: [StockService, CashierStockService, BarConsumptionService, ServingMeasuresService],
})
export class StockModule {}
