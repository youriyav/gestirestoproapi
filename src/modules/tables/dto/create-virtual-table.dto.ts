import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateVirtualTableDto {
  @ApiPropertyOptional({
    description:
      'Real table to split a second customer from (the virtual table is named after it, e.g. "T3-B", and sells from its room\'s menu). Omit for a standalone virtual table.',
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  })
  @IsOptional()
  @IsUUID()
  parentTableId?: string;

  @ApiPropertyOptional({
    description: 'Display name of a standalone virtual table (ignored with parentTableId)',
    example: 'Comptoir',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nom?: string;

  @ApiPropertyOptional({
    description: 'Room of a standalone virtual table (ignored with parentTableId)',
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  })
  @IsOptional()
  @IsUUID()
  emplacementId?: string;
}
