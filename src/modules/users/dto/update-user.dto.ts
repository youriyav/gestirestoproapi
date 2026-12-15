import { PartialType } from '@nestjs/swagger';
import { CreateUserDto } from './create-user.dto';
import { IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @ApiPropertyOptional({
    description: 'User password (optional for updates)',
    example: 'NewSecurePassword123!',
    minLength: 8,
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @ApiPropertyOptional({
    description: '4-digit mobile access code (OWNER/SERVER/CASHIER only)',
    example: '0427',
  })
  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'Le code doit contenir 4 chiffres.' })
  accessCode?: string;
}
