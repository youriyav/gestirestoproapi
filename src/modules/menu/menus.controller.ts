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
  Put,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MenusService, ResolvedMenu } from './menus.service';
import { CreateMenuDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { UpsertMenuEntriesDto } from './dto/upsert-menu-entries.dto';
import { LinkMenuCategoriesDto } from './dto/link-menu-categories.dto';
import { Menu } from './entities/menu.entity';
import { MenuEntry } from './entities/menu-entry.entity';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('menus')
@Controller('menus')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class MenusController {
  constructor(private readonly menusService: MenusService) {}

  @Get()
  @RequirePermission(['menu', 'view'], ['table', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.SERVER, USER_ROLES.CASHIER)
  @ApiOperation({
    summary: "List the restaurant's menus (the default one is created on first use)",
  })
  @ApiResponse({ status: 200, description: 'Return all menus.' })
  async findAll(): Promise<CustomApiResponse<Menu[]>> {
    return { success: true, data: await this.menusService.findAll() };
  }

  @Post()
  @RequirePermission(['menu', 'create'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a menu (empty, or as a copy of copyFromMenuId)' })
  @ApiResponse({ status: 201, description: 'The menu has been created.' })
  @ApiResponse({ status: 409, description: 'A menu with this name already exists.' })
  async create(@Body() dto: CreateMenuDto): Promise<CustomApiResponse<Menu>> {
    return { success: true, data: await this.menusService.create(dto) };
  }

  @Patch(':id')
  @RequirePermission(['menu', 'update'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Rename / reorder a menu, or make it the default' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiResponse({ status: 200, description: 'The menu has been updated.' })
  @ApiResponse({ status: 400, description: 'Cannot unset the default menu directly.' })
  @ApiResponse({ status: 404, description: 'Menu not found.' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMenuDto,
  ): Promise<CustomApiResponse<Menu>> {
    return { success: true, data: await this.menusService.update(id, dto) };
  }

  @Delete(':id')
  @RequirePermission(['menu', 'delete'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a menu (its rooms fall back to the default menu)' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiResponse({ status: 204, description: 'The menu has been deleted.' })
  @ApiResponse({ status: 400, description: 'The default menu cannot be deleted.' })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.menusService.remove(id);
  }

  @Get(':id/resolved')
  @RequirePermission(['menu', 'view'], ['table', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.SERVER, USER_ROLES.CASHIER)
  @ApiOperation({
    summary: 'A whole menu ready to display: categories, each with its dishes at this menu price',
  })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiResponse({ status: 404, description: 'Menu not found.' })
  async getResolved(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomApiResponse<ResolvedMenu>> {
    return { success: true, data: await this.menusService.getResolved(id) };
  }

  @Put(':id/categories')
  @RequirePermission(['menu', 'update'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Show existing categories in this menu; returns the resolved menu' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiResponse({ status: 404, description: 'Menu or category not found in this restaurant.' })
  async linkCategories(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkMenuCategoriesDto,
  ): Promise<CustomApiResponse<ResolvedMenu>> {
    return { success: true, data: await this.menusService.linkCategories(id, dto.categoryIds) };
  }

  @Delete(':id/categories/:categoryId')
  @RequirePermission(['menu', 'delete'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a category (and its dishes) from this menu only' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiParam({ name: 'categoryId', description: 'Category ID (UUID)' })
  async unlinkCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
  ): Promise<void> {
    await this.menusService.unlinkCategory(id, categoryId);
  }

  @Get(':id/entries')
  @RequirePermission(['menu', 'view'], ['table', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.SERVER, USER_ROLES.CASHIER)
  @ApiOperation({ summary: 'List the dishes of a menu, with their price and availability there' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  async findEntries(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomApiResponse<MenuEntry[]>> {
    return { success: true, data: await this.menusService.findEntries(id) };
  }

  @Put(':id/entries')
  @RequirePermission(['menu', 'update'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Add dishes to a menu, or update their price/availability (batch)' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiResponse({ status: 404, description: 'Menu or dish not found in this restaurant.' })
  async upsertEntries(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertMenuEntriesDto,
  ): Promise<CustomApiResponse<MenuEntry[]>> {
    return { success: true, data: await this.menusService.upsertEntries(id, dto.entries) };
  }

  @Delete(':id/entries/:menuItemId')
  @RequirePermission(['menu', 'delete'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a dish from a menu' })
  @ApiParam({ name: 'id', description: 'Menu ID (UUID)' })
  @ApiParam({ name: 'menuItemId', description: 'Dish ID (UUID)' })
  async removeEntry(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('menuItemId', ParseUUIDPipe) menuItemId: string,
  ): Promise<void> {
    await this.menusService.removeEntry(id, menuItemId);
  }
}
