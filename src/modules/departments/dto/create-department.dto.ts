import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateDepartmentDto {
  @ApiProperty({ description: 'Department name', example: 'Cuisine' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  name: string;

  @ApiPropertyOptional({
    description: 'Print a preparation ticket at the till for items of this department',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  printsTicket?: boolean;

  @ApiPropertyOptional({ description: 'Display order (ascending)', default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}
