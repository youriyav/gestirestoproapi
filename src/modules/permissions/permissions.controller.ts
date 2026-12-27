import { Body, Controller, Get, Put, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { PermissionGrid } from '@shared/permissions/permissions';
import { ApiResponse } from '@shared/types';
import { PermissionsService } from './permissions.service';
import { UpdatePermissionsDto } from './dto/update-permissions.dto';

@ApiTags('permissions')
@ApiBearerAuth()
@Controller('permissions')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
@Roles(USER_ROLES.OWNER, USER_ROLES.SUPER_ADMIN)
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get('supervisor')
  @ApiOperation({ summary: "Supervisor permissions of the caller's restaurant" })
  async findSupervisor(): Promise<ApiResponse<PermissionGrid>> {
    return { success: true, data: await this.permissionsService.getSupervisorPermissions() };
  }

  @Put('supervisor')
  @ApiOperation({ summary: 'Replace the supervisor permissions of the restaurant' })
  async updateSupervisor(@Body() dto: UpdatePermissionsDto): Promise<ApiResponse<PermissionGrid>> {
    return {
      success: true,
      data: await this.permissionsService.setSupervisorPermissions(dto.permissions),
    };
  }
}
