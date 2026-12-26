import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Sale } from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';
import { Table } from '../tables/entities/table.entity';
import { TableOrderItem } from '../tables/entities/table-order-item.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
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
  controllers: [SalesController],
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesModule {}
