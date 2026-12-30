import { Controller, Get, Query, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';
import { ProductStatistics, SalesStatisticsService } from './sales-statistics.service';
import { QueryProductStatisticsDto } from './dto/query-product-statistics.dto';

@ApiTags('sales')
@Controller('sales/statistics')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SalesStatisticsController {
  constructor(private readonly salesStatisticsService: SalesStatisticsService) {}

  @Get('products')
  @RequirePermission(['bill', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({
    summary: 'Products sold over a period, filterable by cashier and department',
  })
  @ApiResponse({ status: 200, description: 'Quantity and amount per product.' })
  @ApiResponse({ status: 400, description: 'Invalid filters, or invalid or too long period.' })
  async getProducts(
    @Query() query: QueryProductStatisticsDto,
  ): Promise<CustomApiResponse<ProductStatistics[]>> {
    return { success: true, data: await this.salesStatisticsService.getProducts(query) };
  }
}
