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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';
import { ServingMeasuresService } from './serving-measures.service';
import { CreateServingMeasureDto } from './dto/create-serving-measure.dto';
import { UpdateServingMeasureDto } from './dto/update-serving-measure.dto';
import { ServingMeasure } from './entities/serving-measure.entity';

@ApiTags('serving-measures')
@Controller('serving-measures')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class ServingMeasuresController {
  constructor(private readonly measuresService: ServingMeasuresService) {}

  @Get()
  @RequirePermission(['menu', 'view'], ['inventory', 'view'], ['allocation', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.STOCK_MANAGER, USER_ROLES.CASHIER)
  @ApiOperation({ summary: "List the caller's restaurant's serving measures" })
  async findAll(): Promise<CustomApiResponse<ServingMeasure[]>> {
    return { success: true, data: await this.measuresService.findAll() };
  }

  @Post()
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a serving measure' })
  async create(@Body() dto: CreateServingMeasureDto): Promise<CustomApiResponse<ServingMeasure>> {
    return { success: true, data: await this.measuresService.create(dto) };
  }

  @Patch(':id')
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Rename a serving measure or change its volume' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServingMeasureDto,
  ): Promise<CustomApiResponse<ServingMeasure>> {
    return { success: true, data: await this.measuresService.update(id, dto) };
  }

  @Delete(':id')
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Delete a serving measure — its bottles fall back to cl' })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<CustomApiResponse<null>> {
    await this.measuresService.remove(id);
    return { success: true, data: null };
  }
}
