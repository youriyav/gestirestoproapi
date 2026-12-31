import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { TICKET_TEXT_MAX_LENGTH, TICKET_TEXT_MAX_LINES } from '../ticket-settings';

const MAX_LINES_PATTERN = new RegExp(`^([^\\n]*\\n){0,${TICKET_TEXT_MAX_LINES - 1}}[^\\n]*$`);
const MAX_LINES_MESSAGE = `$property ne doit pas dépasser ${TICKET_TEXT_MAX_LINES} lignes`;

// Absent : inchangé. null est refusé (contrairement à @IsOptional).
const IsProvided = () => ValidateIf((_, value) => value !== undefined);

const NormalizeNewlines = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : value,
  );

export class UpdateTicketSettingsDto {
  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  showLogo?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  showName?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  showAddress?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  showPhone?: boolean;

  @ApiPropertyOptional({ description: 'Lignes imprimées sous les informations du restaurant' })
  @IsProvided()
  @NormalizeNewlines()
  @IsString()
  @MaxLength(TICKET_TEXT_MAX_LENGTH)
  @Matches(MAX_LINES_PATTERN, { message: MAX_LINES_MESSAGE })
  header?: string;

  @ApiPropertyOptional({ description: 'Lignes imprimées en bas du ticket' })
  @IsProvided()
  @NormalizeNewlines()
  @IsString()
  @MaxLength(TICKET_TEXT_MAX_LENGTH)
  @Matches(MAX_LINES_PATTERN, { message: MAX_LINES_MESSAGE })
  footer?: string;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeName?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeContact?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeHeader?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeOrderInfo?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeItems?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeTotal?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largeFooter?: boolean;

  @ApiPropertyOptional()
  @IsProvided()
  @IsBoolean()
  largePreparation?: boolean;
}
