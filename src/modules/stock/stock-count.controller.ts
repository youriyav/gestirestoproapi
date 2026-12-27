import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StockCountService } from './stock-count.service';
import { CreateStockCountDto } from './dto/create-stock-count.dto';
import { StockCount } from './entities/stock-count.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('stock')
@Controller('stock/counts')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
@Roles(USER_ROLES.OWNER, USER_ROLES.STOCK_MANAGER)
@ApiBearerAuth()
export class StockCountController {
  constructor(private readonly stockCountService: StockCountService) {}

  @Get()
  @RequirePermission(['inventory', 'view'])
  @ApiOperation({ summary: 'Last physical inventories, most recent first' })
  async findAll(): Promise<CustomApiResponse<StockCount[]>> {
    return { success: true, data: await this.stockCountService.findAll() };
  }

  @Post()
  @RequirePermission(['inventory', 'create'])
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Record a physical inventory and correct stock to the counted quantities',
  })
  async create(@Body() dto: CreateStockCountDto): Promise<CustomApiResponse<StockCount>> {
    return { success: true, data: await this.stockCountService.create(dto) };
  }
}
