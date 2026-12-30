import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Patch,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { StockLevels, StockService } from './stock.service';
import { QueryStockLevelsDto } from './dto/query-stock-levels.dto';
import { CreateStockItemDto } from './dto/create-stock-item.dto';
import { UpdateStockItemDto } from './dto/update-stock-item.dto';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('stock')
@Controller('stock/items')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
@Roles(USER_ROLES.OWNER, USER_ROLES.STOCK_MANAGER)
@ApiBearerAuth()
export class StockController {
  constructor(private readonly stockService: StockService) {}

  @Get()
  @RequirePermission(['inventory', 'view'], ['allocation', 'view'], ['menu', 'view'])
  @ApiOperation({ summary: "List the caller's own restaurant's stock items" })
  @ApiResponse({
    status: 200,
    description: 'Return all stock items, each with a belowThreshold flag.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async findAll(): Promise<CustomApiResponse<(StockItem & { belowThreshold: boolean })[]>> {
    const items = await this.stockService.findAll();
    return { success: true, data: items };
  }

  @Get('low-stock')
  @RequirePermission(['inventory', 'view'], ['allocation', 'view'])
  @ApiOperation({ summary: 'List stock items currently below their alert threshold' })
  @ApiResponse({ status: 200, description: 'Return the low-stock items.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async findLowStock(): Promise<CustomApiResponse<StockItem[]>> {
    const items = await this.stockService.findLowStock();
    return { success: true, data: items };
  }

  @Post()
  @RequirePermission(['inventory', 'create'])
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a stock item (starts at quantity 0 — record a reception movement next)',
  })
  @ApiResponse({ status: 201, description: 'The stock item has been created.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async create(@Body() dto: CreateStockItemDto): Promise<CustomApiResponse<StockItem>> {
    const item = await this.stockService.create(dto);
    return { success: true, data: item };
  }

  @Patch(':id')
  @RequirePermission(['inventory', 'update'])
  @ApiOperation({
    summary:
      'Update a stock item (name/unit/alertThreshold/costPerUnit — never quantityOnHand directly)',
  })
  @ApiParam({ name: 'id', description: 'Stock item ID (UUID)' })
  @ApiResponse({ status: 200, description: 'The stock item has been updated.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  @ApiResponse({ status: 404, description: 'Stock item not found.' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateStockItemDto,
  ): Promise<CustomApiResponse<StockItem>> {
    const item = await this.stockService.update(id, dto);
    return { success: true, data: item };
  }

  @Delete(':id')
  @RequirePermission(['inventory', 'delete'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a stock item (refused while cashiers still hold some)' })
  @ApiParam({ name: 'id', description: 'Stock item ID (UUID)' })
  @ApiResponse({ status: 409, description: 'Cashiers still hold this item.' })
  async remove(@Param('id') id: string): Promise<CustomApiResponse<null>> {
    await this.stockService.remove(id);
    return { success: true };
  }

  @Get(':id/movements')
  @RequirePermission(['inventory', 'view'])
  @ApiOperation({ summary: 'Movement history for one stock item, most recent first' })
  @ApiParam({ name: 'id', description: 'Stock item ID (UUID)' })
  @ApiResponse({ status: 200, description: 'Return the movement history.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  @ApiResponse({ status: 404, description: 'Stock item not found.' })
  async findMovements(@Param('id') id: string): Promise<CustomApiResponse<StockMovement[]>> {
    const movements = await this.stockService.findMovements(id);
    return { success: true, data: movements };
  }

  @Get(':id/levels')
  @RequirePermission(['inventory', 'view'])
  @ApiOperation({ summary: 'Current level and signed movements since a date, for the chart' })
  @ApiParam({ name: 'id', description: 'Stock item ID (UUID)' })
  @ApiResponse({ status: 200, description: 'Return the level data.' })
  @ApiResponse({ status: 404, description: 'Stock item not found.' })
  async findLevels(
    @Param('id') id: string,
    @Query() query: QueryStockLevelsDto,
  ): Promise<CustomApiResponse<StockLevels>> {
    return { success: true, data: await this.stockService.findLevels(id, query.from) };
  }

  @Post(':id/movements')
  @RequirePermission(['inventory', 'create'])
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Record a reception/perte/ajustement movement, atomically updating quantityOnHand',
  })
  @ApiParam({ name: 'id', description: 'Stock item ID (UUID)' })
  @ApiResponse({ status: 201, description: 'The movement has been recorded.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  @ApiResponse({ status: 404, description: 'Stock item not found.' })
  async recordMovement(
    @Param('id') id: string,
    @Body() dto: CreateStockMovementDto,
  ): Promise<CustomApiResponse<StockMovement>> {
    const movement = await this.stockService.recordMovement(id, dto);
    return { success: true, data: movement };
  }
}
