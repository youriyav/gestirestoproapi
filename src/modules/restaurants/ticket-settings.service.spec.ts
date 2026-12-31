import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Repository } from 'typeorm';
import { ROLES_KEY } from '@modules/auth/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '@modules/permissions/decorators/require-permission.decorator';
import { USER_ROLES } from '@shared/enums/user-roles';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { Restaurant } from './entities/restaurant.entity';
import { UpdateTicketSettingsDto } from './dto/update-ticket-settings.dto';
import { DEFAULT_TICKET_SETTINGS } from './ticket-settings';
import { TicketSettingsController } from './ticket-settings.controller';
import { TicketSettingsService } from './ticket-settings.service';

describe('TicketSettingsService', () => {
  const restaurant = { id: 'r1', name: 'Chez Zoya', phone: '77 00 00 00' } as Restaurant;
  const repository = { findOne: jest.fn(), update: jest.fn() };
  const tenantContext = { getRestaurantIdOrThrow: () => 'r1' };
  const service = new TicketSettingsService(
    repository as unknown as Repository<Restaurant>,
    tenantContext as unknown as TenantContextService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findOne.mockResolvedValue(restaurant);
  });

  it('returns the defaults and the restaurant details when nothing is configured', async () => {
    await expect(service.get()).resolves.toEqual({
      ...DEFAULT_TICKET_SETTINGS,
      restaurantName: 'Chez Zoya',
      restaurantAddress: null,
      restaurantPhone: '77 00 00 00',
      logoUrl: null,
    });
    expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 'r1' } });
  });

  it("only writes the caller's restaurant, keeping the settings not sent", async () => {
    repository.findOne.mockResolvedValue({ ...restaurant, ticketSettings: { header: 'NIF 1' } });

    await service.update({ showPhone: false, footer: undefined });

    expect(repository.update).toHaveBeenCalledWith('r1', {
      ticketSettings: { ...DEFAULT_TICKET_SETTINGS, header: 'NIF 1', showPhone: false },
    });
  });
});

describe('TicketSettingsController access', () => {
  const rolesOf = (handler: 'get' | 'update'): unknown =>
    Reflect.getMetadata(ROLES_KEY, TicketSettingsController.prototype[handler]);

  it('lets the owner write, not the cashier, server or supervisor', () => {
    expect(rolesOf('update')).toEqual([USER_ROLES.SUPER_ADMIN, USER_ROLES.OWNER]);
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, TicketSettingsController.prototype.update),
    ).toBeUndefined();
  });

  it('lets the cashier read', () => {
    expect(rolesOf('get')).toContain(USER_ROLES.CASHIER);
  });
});

describe('UpdateTicketSettingsDto', () => {
  const errorsFor = async (body: object): Promise<string[]> =>
    (await validate(plainToInstance(UpdateTicketSettingsDto, body))).map((e) => e.property);

  it('accepts 10 lines and a partial body', async () => {
    await expect(errorsFor({ header: Array(10).fill('a').join('\r\n') })).resolves.toEqual([]);
  });

  it('rejects too many lines, too long texts and null', async () => {
    await expect(errorsFor({ header: Array(11).fill('a').join('\n') })).resolves.toEqual([
      'header',
    ]);
    await expect(errorsFor({ footer: 'a'.repeat(501) })).resolves.toEqual(['footer']);
    await expect(errorsFor({ showLogo: null })).resolves.toEqual(['showLogo']);
    await expect(errorsFor({ largeTotal: null })).resolves.toEqual(['largeTotal']);
    await expect(errorsFor({ largePreparation: 'oui' })).resolves.toEqual(['largePreparation']);
  });
});
