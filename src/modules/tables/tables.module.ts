import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Table } from './entities/table.entity';
import { TableOrderItem } from './entities/table-order-item.entity';
import { User } from '../users/users.entity';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { TablesController } from './tables.controller';
import { TablesService } from './tables.service';
import { MenuModule } from '../menu/menu.module';
import { StockModule } from '../stock/stock.module';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { DepartmentsModule } from '../departments/departments.module';
import { RecipesModule } from '../recipes/recipes.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Table, TableOrderItem, User, Emplacement, MenuItem]),
    StockModule,
    MenuModule,
    DepartmentsModule,
    RecipesModule,
  ],
  controllers: [TablesController],
  providers: [TablesService],
  exports: [TablesService],
})
export class TablesModule {}
