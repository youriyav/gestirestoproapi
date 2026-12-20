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
import { UsersModule } from '@modules/users/users.module';
import { MailModule } from '@modules/mail/mail.module';

@Module({
  imports: [TypeOrmModule.forFeature([StockItem, StockMovement, CashierStock, CashierStockMovement]), UsersModule, MailModule],
  controllers: [StockController, CashierStockController],
  providers: [StockService, CashierStockService],
  exports: [StockService, CashierStockService],
})
export class StockModule {}
