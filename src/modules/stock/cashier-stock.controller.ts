import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { CashierBalance, CashierStockService } from './cashier-stock.service';
import {
  CashierAllocationDto,
  CashierResetAllDto,
  CashierResetDto,
  CashierSetQuantityDto,
} from './dto/cashier-allocation.dto';
import { CashierStockMovement } from './entities/cashier-stock-movement.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

class BalancesQuery {
  @IsOptional()
  @IsUUID()
  cashierId?: string;

  /** Début de la journée courante (ISO 8601), pour le vendu / l'initial. */
  @IsOptional()
  @IsISO8601()
  from?: string;
}

class MineQuery {
  @IsOptional()
  @IsISO8601()
  from?: string;
}

class MovementsQuery {
  @IsUUID()
  cashierId: string;

  @IsOptional()
  @IsUUID()
  stockItemId?: string;
}

@ApiTags('stock')
@Controller('stock/allocations')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
@Roles(USER_ROLES.OWNER, USER_ROLES.STOCK_MANAGER)
@ApiBearerAuth()
export class CashierStockController {
  constructor(private readonly cashierStockService: CashierStockService) {}

  @Get('mine')
  @Roles(USER_ROLES.CASHIER, USER_ROLES.SERVER, USER_ROLES.OWNER)
  @ApiOperation({
    summary: 'Ma dotation : les produits attribués au caissier connecté et leur solde',
  })
  async findMine(@Query() query: MineQuery): Promise<CustomApiResponse<CashierBalance[]>> {
    return {
      success: true,
      data: await this.cashierStockService.findMine(query.from ? new Date(query.from) : undefined),
    };
  }

  @Get('cashiers')
  @RequirePermission(['allocation', 'view'])
  @ApiOperation({ summary: 'Caissiers du restaurant, pour choisir à qui attribuer du stock' })
  async findCashiers(): Promise<
    CustomApiResponse<{ id: string; firstName: string; lastName: string }[]>
  > {
    return { success: true, data: await this.cashierStockService.findCashiers() };
  }

  @Get()
  @RequirePermission(['allocation', 'view'])
  @ApiOperation({ summary: "Soldes de dotation de tous les caissiers, ou d'un seul" })
  @ApiQuery({ name: 'cashierId', required: false })
  @ApiQuery({ name: 'from', required: false, description: 'Début de la journée (ISO 8601)' })
  async findBalances(@Query() query: BalancesQuery): Promise<CustomApiResponse<CashierBalance[]>> {
    return {
      success: true,
      data: await this.cashierStockService.findBalances(
        query.cashierId,
        query.from ? new Date(query.from) : undefined,
      ),
    };
  }

  @Get('movements')
  @RequirePermission(['allocation', 'view'])
  @ApiOperation({
    summary: "Historique de la dotation d'un caissier (attributions, retours, ventes)",
  })
  async findMovements(
    @Query() query: MovementsQuery,
  ): Promise<CustomApiResponse<CashierStockMovement[]>> {
    return {
      success: true,
      data: await this.cashierStockService.findMovements(query.cashierId, query.stockItemId),
    };
  }

  @Post()
  @RequirePermission(['allocation', 'create'])
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Attribuer un produit de stock à un caissier (sort du stock central)' })
  async allocate(@Body() dto: CashierAllocationDto): Promise<CustomApiResponse<CashierBalance>> {
    return { success: true, data: await this.cashierStockService.allocate(dto) };
  }

  @Post('return')
  @RequirePermission(['allocation', 'update'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Retour d'un produit par le caissier (remis au stock central)" })
  async returnToCentral(
    @Body() dto: CashierAllocationDto,
  ): Promise<CustomApiResponse<CashierBalance>> {
    return { success: true, data: await this.cashierStockService.returnToCentral(dto) };
  }

  @Post('reset')
  @RequirePermission(['allocation', 'update'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Réinitialiser une ligne de dotation (le solde retourne au stock central)',
  })
  async reset(@Body() dto: CashierResetDto): Promise<CustomApiResponse<CashierBalance>> {
    return { success: true, data: await this.cashierStockService.resetBalance(dto) };
  }

  @Post('reset-all')
  @RequirePermission(['allocation', 'delete'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Réinitialiser toutes les dotations d'un caissier" })
  async resetAll(@Body() dto: CashierResetAllDto): Promise<CustomApiResponse<CashierBalance[]>> {
    return { success: true, data: await this.cashierStockService.resetAll(dto) };
  }

  @Post('set')
  @RequirePermission(['allocation', 'update'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Fixer la quantité restante d'une ligne de dotation" })
  async setQuantity(
    @Body() dto: CashierSetQuantityDto,
  ): Promise<CustomApiResponse<CashierBalance>> {
    return { success: true, data: await this.cashierStockService.setBalance(dto) };
  }
}
