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
  Patch,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DepartmentsService } from './departments.service';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { Department } from './entities/department.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('departments')
@Controller('departments')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get()
  @RequirePermission(['menu', 'view'], ['inventory', 'view'], ['table', 'view'], ['bill', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.CASHIER, USER_ROLES.SERVER, USER_ROLES.STOCK_MANAGER)
  @ApiOperation({ summary: "List the caller's restaurant's departments (Cuisine, Bar, …)" })
  @ApiResponse({ status: 200, description: 'Departments, in display order.' })
  async findAll(): Promise<CustomApiResponse<Department[]>> {
    return { success: true, data: await this.departmentsService.findAll() };
  }

  @Post()
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a department' })
  @ApiResponse({ status: 201, description: 'The department has been created.' })
  @ApiResponse({ status: 409, description: 'A department with this name already exists.' })
  async create(@Body() dto: CreateDepartmentDto): Promise<CustomApiResponse<Department>> {
    return { success: true, data: await this.departmentsService.create(dto) };
  }

  @Patch(':id')
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Rename a department or change whether it prints tickets' })
  @ApiResponse({ status: 200, description: 'The department has been updated.' })
  @ApiResponse({ status: 404, description: 'Department not found in this restaurant.' })
  @ApiResponse({ status: 409, description: 'A department with this name already exists.' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ): Promise<CustomApiResponse<Department>> {
    return { success: true, data: await this.departmentsService.update(id, dto) };
  }

  @Delete(':id')
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Delete (soft) a department — its categories/dishes become unassigned' })
  @ApiResponse({ status: 200, description: 'The department has been deleted.' })
  @ApiResponse({ status: 404, description: 'Department not found in this restaurant.' })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<CustomApiResponse<null>> {
    await this.departmentsService.remove(id);
    return { success: true, data: null };
  }
}
