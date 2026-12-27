import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import type { PermissionGrid } from '@shared/permissions/permissions';

export class UpdatePermissionsDto {
  @ApiProperty({
    description: 'Granted actions per module. Unknown modules and actions are ignored.',
    example: { menu: ['view', 'create'], expense: ['view'] },
  })
  @IsObject()
  permissions: PermissionGrid;
}
