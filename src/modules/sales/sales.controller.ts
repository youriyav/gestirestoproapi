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
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SalesAnalytics, SalesService, SalesStats } from './sales.service';
import { CreateSaleDto } from './dto/create-sale.dto';
import { QuerySalesDto } from './dto/query-sales.dto';
import { QuerySalesStatsDto } from './dto/query-sales-stats.dto';
import { QuerySalesAnalyticsDto } from './dto/query-sales-analytics.dto';
import { Sale } from './entities/sale.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { User } from '@modules/auth/decorators/user.decorator';
import { User as UserEntity } from '@modules/users/users.entity';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('sales')
@Controller('sales')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Post()
  @RequirePermission(['bill', 'create'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.CASHIER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Record a sale, printed at the cashier — idempotent by clientId' })
  @ApiResponse({ status: 201, description: 'The sale has been recorded (or already existed).' })
  @ApiResponse({
    status: 400,
    description: 'Invalid payload, or table not found in this restaurant.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async create(
    @Body() createSaleDto: CreateSaleDto,
    @User() user: Partial<UserEntity>,
  ): Promise<CustomApiResponse<Sale>> {
    const sale = await this.salesService.create(createSaleDto, user.id!);
    return { success: true, data: sale };
  }

  @Get('stats')
  @RequirePermission(['bill', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({
    summary: "Owner dashboard figures over a period, from the caller's restaurant's sales",
  })
  @ApiResponse({
    status: 200,
    description: 'Revenue, order count, payment breakdown and server ranking.',
  })
  @ApiResponse({ status: 400, description: 'Invalid or too long period.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async getStats(@Query() query: QuerySalesStatsDto): Promise<CustomApiResponse<SalesStats>> {
    const stats = await this.salesService.getStats(query);
    return { success: true, data: stats };
  }

  @Get('analytics')
  @RequirePermission(['bill', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({
    summary: 'Dashboard charts: sales of a period and the previous one, dishes sold and unsold',
  })
  @ApiResponse({ status: 200, description: 'Sales points, products and unsold dishes.' })
  @ApiResponse({ status: 400, description: 'Invalid or too long period.' })
  async getAnalytics(
    @Query() query: QuerySalesAnalyticsDto,
  ): Promise<CustomApiResponse<SalesAnalytics>> {
    return { success: true, data: await this.salesService.getAnalytics(query) };
  }

  @Get()
  @RequirePermission(['bill', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({
    summary: "List the caller's own restaurant's sales, filterable by day and cashier",
  })
  @ApiResponse({ status: 200, description: 'Return paginated sales.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async findAll(@Query() query: QuerySalesDto): Promise<
    CustomApiResponse<{
      data: Sale[];
      meta: { total: number; page: number; limit: number; totalPages: number };
    }>
  > {
    const result = await this.salesService.findAll(query);
    return { success: true, data: result };
  }
}
