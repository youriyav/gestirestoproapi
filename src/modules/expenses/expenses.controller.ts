import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ExpensesService, PaginatedExpenses } from './expenses.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { QueryExpensesDto } from './dto/query-expenses.dto';
import { Expense } from './entities/expense.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { User } from '@modules/auth/decorators/user.decorator';
import { User as UserEntity } from '@modules/users/users.entity';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('expenses')
@Controller('expenses')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Post()
  @RequirePermission(['expense', 'create'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.CASHIER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Record money taken out of the till (amount + reason) — idempotent by clientId',
  })
  @ApiResponse({ status: 201, description: 'The expense has been recorded (or already existed).' })
  @ApiResponse({ status: 400, description: 'Invalid payload.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async create(
    @Body() createExpenseDto: CreateExpenseDto,
    @User() user: Partial<UserEntity>,
  ): Promise<CustomApiResponse<Expense>> {
    const expense = await this.expensesService.create(createExpenseDto, user.id!);
    return { success: true, data: expense };
  }

  @Get()
  @RequirePermission(['expense', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({
    summary: "List the caller's own restaurant's expenses, filterable by day and cashier",
  })
  @ApiResponse({ status: 200, description: 'Return paginated expenses and their total amount.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Forbidden.' })
  async findAll(@Query() query: QueryExpensesDto): Promise<CustomApiResponse<PaginatedExpenses>> {
    const result = await this.expensesService.findAll(query);
    return { success: true, data: result };
  }

  @Delete(':id')
  @RequirePermission(['expense', 'delete'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Delete (soft) an expense recorded by mistake' })
  @ApiResponse({ status: 200, description: 'The expense has been deleted.' })
  @ApiResponse({ status: 404, description: 'Expense not found in this restaurant.' })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<CustomApiResponse<null>> {
    await this.expensesService.remove(id);
    return { success: true, data: null };
  }
}
