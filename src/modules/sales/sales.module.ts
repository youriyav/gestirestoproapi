import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Sale } from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';
import { Table } from '../tables/entities/table.entity';
import { TableOrderItem } from '../tables/entities/table-order-item.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { SalesStatisticsController } from './sales-statistics.controller';
import { SalesStatisticsService } from './sales-statistics.service';
import { StockModule } from '../stock/stock.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { DepartmentsModule } from '../departments/departments.module';
import { RecipesModule } from '../recipes/recipes.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Sale, SaleItem, Table, TableOrderItem, MenuItem]),
    StockModule,
    ExpensesModule,
    DepartmentsModule,
    RecipesModule,
  ],
  controllers: [SalesController, SalesStatisticsController],
  providers: [SalesService, SalesStatisticsService],
  exports: [SalesService],
})
export class SalesModule {}
