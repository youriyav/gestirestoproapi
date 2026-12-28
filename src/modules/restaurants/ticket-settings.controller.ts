import { Body, Controller, Get, Patch, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '@modules/auth/decorators/roles.decorator';
import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { ApiResponse as CustomApiResponse } from '@shared/types';
import { UpdateTicketSettingsDto } from './dto/update-ticket-settings.dto';
import { TicketSettingsService, TicketSettingsView } from './ticket-settings.service';

@ApiTags('ticket-settings')
@Controller('ticket-settings')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class TicketSettingsController {
  constructor(private readonly ticketSettingsService: TicketSettingsService) {}

  @Get()
  @RequirePermission(['bill', 'view'], ['table', 'view'])
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER, USER_ROLES.CASHIER, USER_ROLES.SERVER)
  @ApiOperation({ summary: "Entête et bas de page des tickets du restaurant de l'appelant" })
  @ApiResponse({ status: 200, description: 'Réglages et informations imprimables.' })
  async get(): Promise<CustomApiResponse<TicketSettingsView>> {
    return { success: true, data: await this.ticketSettingsService.get() };
  }

  @Patch()
  @Roles(USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER)
  @ApiOperation({ summary: 'Modifier l’entête et le bas de page des tickets' })
  @ApiResponse({ status: 200, description: 'Réglages enregistrés.' })
  async update(
    @Body() dto: UpdateTicketSettingsDto,
  ): Promise<CustomApiResponse<TicketSettingsView>> {
    return { success: true, data: await this.ticketSettingsService.update(dto) };
  }
}
