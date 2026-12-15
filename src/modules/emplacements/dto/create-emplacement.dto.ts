import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';

export class CreateEmplacementDto {
  @ApiProperty({
    description: 'Location/zone display name',
    example: 'Terrasse',
  })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiPropertyOptional({
    description: 'Display order (ascending)',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @ApiPropertyOptional({
    description: "Menu this room sells from; null/absent = the restaurant's default menu",
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  menuId?: string | null;
}
