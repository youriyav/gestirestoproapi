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
import { UsersModule } from '@modules/users/users.module';
import { MailModule } from '@modules/mail/mail.module';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { BarConsumptionService } from './bar-consumption.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StockItem,
      StockMovement,
      CashierStock,
      CashierStockMovement,
      StockCount,
      RecipeIngredient,
      RecipePortion,
    ]),
    UsersModule,
    MailModule,
  ],
  controllers: [StockController, CashierStockController, StockCountController],
  providers: [StockService, CashierStockService, StockCountService, BarConsumptionService],
  exports: [StockService, CashierStockService, BarConsumptionService],
})
export class StockModule {}
