import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { Restaurant } from './entities/restaurant.entity';
import { UpdateTicketSettingsDto } from './dto/update-ticket-settings.dto';
import { DEFAULT_TICKET_SETTINGS, TicketSettings } from './ticket-settings';

/** Réglages + informations du restaurant imprimables en tête de ticket. */
export interface TicketSettingsView extends TicketSettings {
  restaurantName: string;
  restaurantAddress: string | null;
  restaurantPhone: string | null;
  logoUrl: string | null;
}

/** Toujours limité au restaurant de l'appelant (tenant), jamais à un id reçu. */
@Injectable()
export class TicketSettingsService {
  constructor(
    @InjectRepository(Restaurant)
    private readonly restaurantRepository: Repository<Restaurant>,
    private readonly tenantContext: TenantContextService,
  ) {}

  async get(): Promise<TicketSettingsView> {
    return this.toView(await this.findCurrentRestaurant());
  }

  async update(dto: UpdateTicketSettingsDto): Promise<TicketSettingsView> {
    const restaurant = await this.findCurrentRestaurant();
    const changes = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    ) as Partial<TicketSettings>;
    const ticketSettings = { ...DEFAULT_TICKET_SETTINGS, ...restaurant.ticketSettings, ...changes };

    await this.restaurantRepository.update(restaurant.id, { ticketSettings });
    return this.toView({ ...restaurant, ticketSettings });
  }

  private async findCurrentRestaurant(): Promise<Restaurant> {
    const restaurant = await this.restaurantRepository.findOne({
      where: { id: this.tenantContext.getRestaurantIdOrThrow() },
    });
    if (!restaurant) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'Restaurant introuvable',
      });
    }
    return restaurant;
  }

  private toView(restaurant: Restaurant): TicketSettingsView {
    return {
      ...DEFAULT_TICKET_SETTINGS,
      ...restaurant.ticketSettings,
      restaurantName: restaurant.name,
      restaurantAddress: restaurant.address ?? null,
      restaurantPhone: restaurant.phone ?? null,
      logoUrl: restaurant.logoUrl ?? null,
    };
  }
}
