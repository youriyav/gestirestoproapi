import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { CreateRestaurantDto } from './create-restaurant.dto';
import { CreateRestaurantOwnerDto } from './create-restaurant-owner.dto';

/** Every owner field optional on update — an empty password keeps the current one. */
export class UpdateRestaurantOwnerDto extends PartialType(CreateRestaurantOwnerDto) {}

/**
 * `plan` is deliberately excluded — it's immutable via PATCH /restaurants/:id
 * for every caller. Still readable on every response (drives MRR), just not
 * settable here; ValidationPipe({ whitelist: true }) also strips it from the
 * request body if a client still sends it, so this isn't type-only.
 * `owner` is redeclared as a partial: it patches the existing OWNER account
 * (or creates one, if the restaurant has none yet).
 */
export class UpdateRestaurantDto extends PartialType(
  OmitType(CreateRestaurantDto, ['plan', 'owner'] as const),
) {
  @ApiPropertyOptional({ type: UpdateRestaurantOwnerDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateRestaurantOwnerDto)
  owner?: UpdateRestaurantOwnerDto;
}
