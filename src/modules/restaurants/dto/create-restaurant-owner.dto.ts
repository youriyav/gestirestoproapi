import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

/** Owner account created together with its restaurant (POST /restaurants). */
export class CreateRestaurantOwnerDto {
  @ApiProperty({ description: 'Owner first name', example: 'Aïcha' })
  @IsNotEmpty()
  @IsString()
  first_name: string;

  @ApiProperty({ description: 'Owner last name', example: 'Ngaba' })
  @IsNotEmpty()
  @IsString()
  last_name: string;

  @ApiProperty({ description: 'Owner email, used for web login', example: 'aicha@example.com' })
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @ApiProperty({ description: 'Owner phone, used for mobile login', example: '+236 70 12 34 56' })
  @IsNotEmpty()
  @IsString()
  phone: string;

  @ApiProperty({ description: 'Owner password (min 8 chars), used for web login', minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;
}
