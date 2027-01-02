import { ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { ServingMeasure } from './entities/serving-measure.entity';
import { ServingMeasuresService } from './serving-measures.service';

describe('ServingMeasuresService', () => {
  const repository = {
    findOne: jest.fn(),
    create: jest.fn((v) => v),
    save: jest.fn((v) => v),
    delete: jest.fn(),
    manager: { query: jest.fn() },
  };
  const tenant = { getRestaurantIdOrThrow: () => 'resto-1', getUserId: () => 'user-1' };
  const service = new ServingMeasuresService(
    repository as unknown as Repository<ServingMeasure>,
    tenant as unknown as TenantContextService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('refuse un nom déjà pris dans le restaurant', async () => {
    repository.findOne.mockResolvedValue({ id: 'm1', name: 'Shot' });
    await expect(service.create({ name: 'Shot', volumeCl: 4 })).rejects.toThrow(ConflictException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('refuse de supprimer une mesure utilisée par une recette', async () => {
    repository.findOne.mockResolvedValue({ id: 'm1', name: 'Shot' });
    repository.manager.query.mockResolvedValue([{ name: 'Gin Tonic' }]);
    await expect(service.remove('m1')).rejects.toThrow('Gin Tonic');
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('crée les mesures par défaut du restaurant', async () => {
    await service.createDefaults({ getRepository: () => repository } as never, 'resto-2');
    expect(repository.save).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ name: 'Baby', volumeCl: 2, restaurantId: 'resto-2' })]),
    );
  });
});
