import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { RestaurantsService } from './restaurants.service';
import { Restaurant, RESTAURANT_PLAN, RESTAURANT_STATUS } from './entities/restaurant.entity';
import { MinioService } from '@modules/storage/minio.service';
import { DepartmentsService } from '@modules/departments/departments.service';
import { ServingMeasuresService } from '@modules/stock/serving-measures.service';
import { User } from '@modules/users/users.entity';
import { USER_ROLES } from '@shared/enums/user-roles';
import { RESTAURANT_LOGO_UPLOAD_PATH } from './restaurants.constants';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(): MockRepository<T> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findAndCount: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn(),
  remove: jest.fn(),
  softDelete: jest.fn(),
});

describe('RestaurantsService', () => {
  let service: RestaurantsService;
  let restaurantRepository: MockRepository<Restaurant>;
  let minioService: { uploadFile: jest.Mock; deleteFile: jest.Mock };
  let txRestaurantRepository: MockRepository<Restaurant>;
  let txUserRepository: MockRepository<User>;
  let departmentsService: { createDefaults: jest.Mock };

  beforeEach(async () => {
    txRestaurantRepository = createMockRepository();
    txUserRepository = createMockRepository();
    departmentsService = { createDefaults: jest.fn() };
    const manager = {
      getRepository: jest.fn((entity: unknown) =>
        entity === User ? txUserRepository : txRestaurantRepository,
      ),
    };
    const dataSource = {
      transaction: jest.fn((work: (m: typeof manager) => unknown) => work(manager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RestaurantsService,
        { provide: getRepositoryToken(Restaurant), useValue: createMockRepository() },
        { provide: MinioService, useValue: { uploadFile: jest.fn(), deleteFile: jest.fn() } },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: DepartmentsService, useValue: departmentsService },
        { provide: ServingMeasuresService, useValue: { createDefaults: jest.fn() } },
      ],
    }).compile();

    service = module.get<RestaurantsService>(RestaurantsService);
    restaurantRepository = module.get(getRepositoryToken(Restaurant));
    minioService = module.get(MinioService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('saves the restaurant with a client-supplied, available slug as-is', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);
      txRestaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.create({
        name: 'Le Bangui Chic',
        slug: 'le-bangui-chic',
      } as never);

      expect(result.slug).toBe('le-bangui-chic');
    });

    it('creates the default departments with the restaurant', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);
      txRestaurantRepository.save!.mockImplementation((entity: object) =>
        Promise.resolve({ ...entity, id: 'resto-1' }),
      );

      await service.create({ name: 'Le Bangui Chic' } as never);

      expect(departmentsService.createDefaults).toHaveBeenCalledWith(expect.anything(), 'resto-1');
    });

    it('rejects a client-supplied slug that is already taken', async () => {
      restaurantRepository.findOne!.mockResolvedValue({ id: 'existing', slug: 'le-bangui-chic' });

      await expect(
        service.create({ name: 'Le Bangui Chic', slug: 'le-bangui-chic' } as never),
      ).rejects.toThrow(ConflictException);
      expect(txRestaurantRepository.save).not.toHaveBeenCalled();
    });

    it('rejects a client-supplied slug that is reserved', async () => {
      await expect(service.create({ name: 'Admin Panel', slug: 'admin' } as never)).rejects.toThrow(
        BadRequestException,
      );
      expect(txRestaurantRepository.save).not.toHaveBeenCalled();
    });

    it('auto-generates a slug from the name when none is supplied', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);
      txRestaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.create({ name: 'Le Bangui Chic' } as never);

      expect(result.slug).toBe('le-bangui-chic');
    });

    it('disambiguates an auto-generated slug on collision with a numeric suffix', async () => {
      restaurantRepository
        .findOne!.mockResolvedValueOnce({ id: 'existing-1', slug: 'le-bangui-chic' })
        .mockResolvedValueOnce({ id: 'existing-2', slug: 'le-bangui-chic-2' })
        .mockResolvedValueOnce(null);
      txRestaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.create({ name: 'Le Bangui Chic' } as never);

      expect(result.slug).toBe('le-bangui-chic-3');
    });

    it('skips a reserved word when disambiguating an auto-generated slug', async () => {
      // Name slugifies to exactly a reserved word ("api") — must skip straight to "-2".
      restaurantRepository.findOne!.mockResolvedValue(null);
      txRestaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.create({ name: 'API' } as never);

      expect(result.slug).toBe('api-2');
    });

    const owner = {
      first_name: 'Aïcha',
      last_name: 'Ngaba',
      email: 'aicha@example.com',
      phone: '70123456',
      password: 'Secret123!',
    };

    it('creates the owner with the restaurant: OWNER role, hashed password, 4-digit access code', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);
      txUserRepository.findOne!.mockResolvedValue(null);
      txRestaurantRepository.save!.mockImplementation((entity: object) =>
        Promise.resolve({ ...entity, id: 'resto-1' }),
      );
      txUserRepository.save!.mockImplementation((entity: object) =>
        Promise.resolve({ ...entity, id: 'owner-1' }),
      );

      const result = await service.create({ name: 'Le Bangui Chic', owner } as never);

      const savedOwner = txUserRepository.save!.mock.calls[0][0];
      expect(savedOwner).toMatchObject({
        email: owner.email,
        phone: owner.phone,
        role: USER_ROLES.OWNER,
        restaurantId: 'resto-1',
        isActivate: true,
      });
      expect(savedOwner.password).not.toBe(owner.password);
      expect(savedOwner.accessCode).toMatch(/^\d{4}$/);
      expect(result.owner).toMatchObject({ id: 'owner-1', accessCode: savedOwner.accessCode });
      expect(result.owner).not.toHaveProperty('password');
      expect(restaurantRepository.save).not.toHaveBeenCalled();
    });

    it('rejects an owner email already in use and saves nothing', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);
      txUserRepository.findOne!.mockResolvedValueOnce({ id: 'someone', email: owner.email });

      await expect(service.create({ name: 'Le Bangui Chic', owner } as never)).rejects.toThrow(
        ConflictException,
      );
      expect(txRestaurantRepository.save).not.toHaveBeenCalled();
      expect(txUserRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('leaves plan untouched when it is not part of the update payload', async () => {
      const restaurant = {
        id: '1',
        slug: 'le-bangui-chic',
        plan: RESTAURANT_PLAN.PRO,
        status: RESTAURANT_STATUS.ACTIVE,
      };
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      restaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.update('1', { city: 'Bimbo' } as never);

      expect(result.plan).toBe(RESTAURANT_PLAN.PRO);
      expect(result.mrr).toBe(25000);
    });

    it('rejects renaming the slug to one already taken by another restaurant', async () => {
      const restaurant = { id: '1', slug: 'le-bangui-chic', status: RESTAURANT_STATUS.ACTIVE };
      restaurantRepository
        .findOne!.mockResolvedValueOnce(restaurant) // findEntityOrFail
        .mockResolvedValueOnce({ id: '2', slug: 'le-bangui-chic-nouveau' }); // assertSlugAvailable

      await expect(
        service.update('1', { slug: 'le-bangui-chic-nouveau' } as never),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects renaming the slug to a reserved word', async () => {
      const restaurant = { id: '1', slug: 'le-bangui-chic', status: RESTAURANT_STATUS.ACTIVE };
      restaurantRepository.findOne!.mockResolvedValueOnce(restaurant);

      await expect(service.update('1', { slug: 'www' } as never)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('update with owner', () => {
    const restaurant = { id: 'resto-1', slug: 'le-bangui-chic', name: 'Le Bangui Chic' };
    const existingOwner = {
      id: 'owner-1',
      email: 'old@example.com',
      phone: '70000000',
      password: 'old-hash',
      role: USER_ROLES.OWNER,
    };

    it('patches the existing owner and keeps the password when none is given', async () => {
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      txUserRepository
        .findOne!.mockResolvedValueOnce({ ...existingOwner }) // current owner
        .mockResolvedValueOnce(null); // new email is free
      txUserRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      txRestaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.update('resto-1', {
        owner: { first_name: 'Aïcha', email: 'new@example.com' },
      } as never);

      const saved = txUserRepository.save!.mock.calls[0][0];
      expect(saved).toMatchObject({ id: 'owner-1', first_name: 'Aïcha', email: 'new@example.com' });
      expect(saved.password).toBe('old-hash');
      expect(result.owner).toMatchObject({ id: 'owner-1', email: 'new@example.com' });
      expect(result.owner).not.toHaveProperty('password');
    });

    it('rejects an owner phone already used by someone else', async () => {
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      txUserRepository
        .findOne!.mockResolvedValueOnce({ ...existingOwner })
        .mockResolvedValueOnce({ id: 'someone-else', phone: '71111111' });

      await expect(
        service.update('resto-1', { owner: { phone: '71111111' } } as never),
      ).rejects.toThrow(ConflictException);
      expect(txUserRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('findActiveBySlugOrNotFound', () => {
    it('returns the restaurant when the slug exists and is active', async () => {
      const restaurant = { id: '1', slug: 'le-bangui-chic', status: RESTAURANT_STATUS.ACTIVE };
      restaurantRepository.findOne!.mockResolvedValue(restaurant);

      await expect(service.findActiveBySlugOrNotFound('le-bangui-chic')).resolves.toBe(restaurant);
    });

    it('404s when the slug does not exist', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);

      await expect(service.findActiveBySlugOrNotFound('unknown')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('404s when the restaurant is still in trial', async () => {
      restaurantRepository.findOne!.mockResolvedValue({
        id: '1',
        slug: 'le-bangui-chic',
        status: RESTAURANT_STATUS.TRIAL,
      });

      await expect(service.findActiveBySlugOrNotFound('le-bangui-chic')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('404s when the restaurant is suspended', async () => {
      restaurantRepository.findOne!.mockResolvedValue({
        id: '1',
        slug: 'le-bangui-chic',
        status: RESTAURANT_STATUS.SUSPENDED,
      });

      await expect(service.findActiveBySlugOrNotFound('le-bangui-chic')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('remove', () => {
    it('deletes the stored logo before removing a restaurant that has one', async () => {
      const restaurant = { id: '1', logoObjectKey: 'restaurant-logo/old.jpg' };
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      minioService.deleteFile.mockResolvedValue(undefined);

      await service.remove('1');

      expect(minioService.deleteFile).toHaveBeenCalledWith('1', 'restaurant-logo/old.jpg');
      expect(restaurantRepository.softDelete).toHaveBeenCalledWith('1');
    });

    it('does not call MinIO when the restaurant has no logo', async () => {
      const restaurant = { id: '1', logoObjectKey: null };
      restaurantRepository.findOne!.mockResolvedValue(restaurant);

      await service.remove('1');

      expect(minioService.deleteFile).not.toHaveBeenCalled();
      expect(restaurantRepository.softDelete).toHaveBeenCalledWith('1');
    });
  });

  describe('uploadLogo', () => {
    it('replaces an existing logo and persists the new URL/object key', async () => {
      const restaurant = {
        id: '1',
        logoObjectKey: 'restaurant-logo/old.jpg',
        status: RESTAURANT_STATUS.TRIAL,
        plan: RESTAURANT_PLAN.ESSENTIEL,
      };
      const file = { buffer: Buffer.from(''), originalname: 'new.jpg' } as Express.Multer.File;
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      restaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      minioService.deleteFile.mockResolvedValue(undefined);
      minioService.uploadFile.mockResolvedValue({
        objectKey: 'restaurant-logo/new.jpg',
        url: 'http://minio/1/restaurant-logo/new.jpg',
        size: 10,
        mimeType: 'image/jpeg',
      });

      const result = await service.uploadLogo('1', file);

      expect(minioService.deleteFile).toHaveBeenCalledWith('1', 'restaurant-logo/old.jpg');
      expect(minioService.uploadFile).toHaveBeenCalledWith('1', file, RESTAURANT_LOGO_UPLOAD_PATH);
      expect(restaurantRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          logoUrl: 'http://minio/1/restaurant-logo/new.jpg',
          logoObjectKey: 'restaurant-logo/new.jpg',
        }),
      );
      expect(result.logoUrl).toBe('http://minio/1/restaurant-logo/new.jpg');
    });

    it('does not call deleteFile when there was no existing logo', async () => {
      const restaurant = {
        id: '1',
        logoObjectKey: null,
        status: RESTAURANT_STATUS.TRIAL,
        plan: RESTAURANT_PLAN.ESSENTIEL,
      };
      const file = { buffer: Buffer.from(''), originalname: 'first.jpg' } as Express.Multer.File;
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      restaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      minioService.uploadFile.mockResolvedValue({
        objectKey: 'restaurant-logo/first.jpg',
        url: 'http://minio/1/restaurant-logo/first.jpg',
        size: 10,
        mimeType: 'image/jpeg',
      });

      await service.uploadLogo('1', file);

      expect(minioService.deleteFile).not.toHaveBeenCalled();
    });

    it('still uploads the new logo if deleting the old one fails', async () => {
      const restaurant = {
        id: '1',
        logoObjectKey: 'restaurant-logo/broken.jpg',
        status: RESTAURANT_STATUS.TRIAL,
        plan: RESTAURANT_PLAN.ESSENTIEL,
      };
      const file = { buffer: Buffer.from(''), originalname: 'new.jpg' } as Express.Multer.File;
      restaurantRepository.findOne!.mockResolvedValue(restaurant);
      restaurantRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      minioService.deleteFile.mockRejectedValue(new Error('bucket unreachable'));
      minioService.uploadFile.mockResolvedValue({
        objectKey: 'restaurant-logo/new.jpg',
        url: 'http://minio/1/restaurant-logo/new.jpg',
        size: 10,
        mimeType: 'image/jpeg',
      });

      const result = await service.uploadLogo('1', file);

      expect(result.logoObjectKey).toBe('restaurant-logo/new.jpg');
    });

    it('404s when the restaurant does not exist', async () => {
      restaurantRepository.findOne!.mockResolvedValue(null);

      await expect(service.uploadLogo('missing', {} as Express.Multer.File)).rejects.toThrow(
        NotFoundException,
      );
      expect(minioService.uploadFile).not.toHaveBeenCalled();
    });
  });
});
