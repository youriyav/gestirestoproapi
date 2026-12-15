import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';

export class CreateMenuDto {
  @ApiProperty({ description: 'Menu display name', example: 'Menu VIP' })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiPropertyOptional({
    description: "Make this the restaurant's default menu (the previous default loses the status)",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ description: 'Display order (ascending)', example: 0, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @ApiPropertyOptional({
    description:
      'Start as a copy of this menu (its categories, dishes and prices). Omit to start empty.',
  })
  @IsOptional()
  @IsUUID()
  copyFromMenuId?: string;
}
