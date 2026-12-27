import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Recipe, RecipesService } from './recipes.service';
import { ReplaceRecipeDto } from './dto/replace-recipe.dto';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';

@ApiTags('recipes')
@Controller('recipes')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
@Roles(USER_ROLES.OWNER, USER_ROLES.STOCK_MANAGER)
@ApiBearerAuth()
export class RecipesController {
  constructor(private readonly recipesService: RecipesService) {}

  @Get()
  @RequirePermission(['inventory', 'view'])
  @ApiOperation({ summary: 'Every dish of the restaurant with its recipe (possibly empty)' })
  async findAll(): Promise<CustomApiResponse<Recipe[]>> {
    return { success: true, data: await this.recipesService.findAll() };
  }

  @Put(':menuItemId')
  @RequirePermission(['inventory', 'update'])
  @ApiOperation({ summary: "Replace a dish's recipe (empty list removes it)" })
  async replace(
    @Param('menuItemId', ParseUUIDPipe) menuItemId: string,
    @Body() dto: ReplaceRecipeDto,
  ): Promise<CustomApiResponse<Recipe>> {
    return { success: true, data: await this.recipesService.replace(menuItemId, dto) };
  }
}
