import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { BaseService } from '@shared/services/base.service';
import { USER_ROLES } from '@shared/enums/user-roles';
import { MinioService } from '@modules/storage/minio.service';
import { DepartmentsService } from '@modules/departments/departments.service';
import { ServingMeasuresService } from '@modules/stock/serving-measures.service';
import { User } from '@modules/users/users.entity';
import { Emplacement } from '@modules/emplacements/entities/emplacement.entity';
import { generateAccessCode } from '@modules/users/users.service';
import { Restaurant, RESTAURANT_STATUS } from './entities/restaurant.entity';
import {
  RESERVED_SLUGS,
  RESTAURANT_LOGO_UPLOAD_PATH,
  RESTAURANT_PLAN_PRICE_MONTHLY,
} from './restaurants.constants';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { CreateRestaurantOwnerDto } from './dto/create-restaurant-owner.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';
import { QueryRestaurantsDto } from './dto/query-restaurants.dto';
import { slugify } from '@shared/utils/slugify';

export type RestaurantWithMrr = Restaurant & { mrr: number };

export type RestaurantOwnerSummary = Pick<
  User,
  'id' | 'first_name' | 'last_name' | 'email' | 'phone'
> &
  Partial<Pick<User, 'accessCode'>>;
export type RestaurantWithOwner = Restaurant & { owner?: RestaurantOwnerSummary };

function toOwnerSummary(user: User): RestaurantOwnerSummary {
  return {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    phone: user.phone,
  };
}

/**
 * Restaurant is the tenant root, not a tenant member — it has no restaurantId
 * to scope by, so this extends the plain BaseService, not TenantScopedBaseService.
 */
@Injectable()
export class RestaurantsService extends BaseService<Restaurant> {
  private readonly logger = new Logger(RestaurantsService.name);

  constructor(
    @InjectRepository(Restaurant)
    private readonly restaurantRepository: Repository<Restaurant>,
    private readonly minioService: MinioService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly departmentsService: DepartmentsService,
    private readonly servingMeasuresService: ServingMeasuresService,
  ) {
    super(restaurantRepository);
  }

  /**
   * MRR is derived, not stored: a restaurant only contributes revenue while
   * `status` is ACTIVE, at its current plan's monthly price.
   */
  private withMrr(restaurant: Restaurant): RestaurantWithMrr {
    const mrr =
      restaurant.status === RESTAURANT_STATUS.ACTIVE
        ? RESTAURANT_PLAN_PRICE_MONTHLY[restaurant.plan]
        : 0;
    return { ...restaurant, mrr };
  }

  async findAllPaginated(query: QueryRestaurantsDto): Promise<{
    data: RestaurantWithMrr[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const { status, page = 1, limit = 20 } = query;

    const where: FindOptionsWhere<Restaurant> = {};
    if (status) where.status = status;

    const [data, total] = await this.restaurantRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data: data.map((restaurant) => this.withMrr(restaurant)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private async findEntityOrFail(id: string): Promise<Restaurant> {
    const restaurant = await this.restaurantRepository.findOne({ where: { id } });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant with ID ${id} not found`);
    }

    return restaurant;
  }

  async findOne(id: string): Promise<RestaurantWithMrr> {
    return this.withMrr(await this.findEntityOrFail(id));
  }

  /** GET /restaurants/:id — same as findOne(), plus the OWNER account (no password/code). */
  async findOneWithOwner(
    id: string,
  ): Promise<RestaurantWithMrr & { owner: RestaurantOwnerSummary | null }> {
    const restaurant = await this.findOne(id);
    const owner = await this.dataSource
      .getRepository(User)
      .findOne({ where: { restaurantId: id, role: USER_ROLES.OWNER } });
    return { ...restaurant, owner: owner ? toOwnerSummary(owner) : null };
  }

  /**
   * Creates the restaurant and, when given, its OWNER account in one
   * transaction — a taken owner email/phone rolls the restaurant back too.
   * Goes through the raw repositories rather than UsersService.create(),
   * which is tenant-scoped (SUPER_ADMIN has no tenant context here). The
   * owner's generated access code is exposed only in this response, like
   * UsersService.create().
   */
  async create(dto: CreateRestaurantDto): Promise<RestaurantWithOwner> {
    const { owner, ...restaurantData } = dto;
    const slug = restaurantData.slug
      ? await this.assertSlugAvailable(restaurantData.slug)
      : await this.generateAvailableSlug(restaurantData.name);

    // Every restaurant starts with the default departments (Cuisine, Bar).
    if (!owner) {
      return this.dataSource.transaction(async (manager) => {
        const restaurant = await manager
          .getRepository(Restaurant)
          .save({ ...restaurantData, slug });
        await this.departmentsService.createDefaults(manager, restaurant.id);
        await this.servingMeasuresService.createDefaults(manager, restaurant.id);
        return restaurant;
      });
    }

    return this.dataSource.transaction(async (manager) => {
      await this.assertOwnerContactAvailable(manager, owner);
      const restaurant = await manager.getRepository(Restaurant).save({ ...restaurantData, slug });
      await this.departmentsService.createDefaults(manager, restaurant.id);
      await this.servingMeasuresService.createDefaults(manager, restaurant.id);
      const savedOwner = await this.createOwner(manager, restaurant.id, owner);
      return {
        ...restaurant,
        owner: { ...toOwnerSummary(savedOwner), accessCode: savedOwner.accessCode },
      };
    });
  }

  /**
   * Updates the restaurant and, when `owner` is given, its OWNER account in
   * the same transaction: patches the existing owner, or creates one (full
   * details + password required) for a restaurant that has none yet.
   */
  async update(
    id: string,
    dto: UpdateRestaurantDto,
  ): Promise<RestaurantWithOwner & RestaurantWithMrr> {
    const { owner, ...restaurantData } = dto;
    const restaurant = await this.findEntityOrFail(id);

    if (restaurantData.slug && restaurantData.slug !== restaurant.slug) {
      await this.assertSlugAvailable(restaurantData.slug);
    }

    Object.assign(restaurant, restaurantData);

    if (!owner) {
      const saved = await this.restaurantRepository.save(restaurant);
      return this.withMrr(saved);
    }

    return this.dataSource.transaction(async (manager) => {
      const userRepository = manager.getRepository(User);
      const existing = await userRepository.findOne({
        where: { restaurantId: id, role: USER_ROLES.OWNER },
      });

      let savedOwner: User;
      if (existing) {
        await this.assertOwnerContactAvailable(manager, owner, existing);
        const { password, ...ownerData } = owner;
        Object.assign(existing, ownerData);
        if (password) existing.password = await bcrypt.hash(password, 10);
        savedOwner = await userRepository.save(existing);
      } else {
        const { first_name, last_name, email, phone, password } = owner;
        if (!first_name || !last_name || !email || !phone || !password) {
          throw new BadRequestException(
            "Ce restaurant n'a pas encore de propriétaire : prénom, nom, email, téléphone et mot de passe sont requis.",
          );
        }
        await this.assertOwnerContactAvailable(manager, owner);
        savedOwner = await this.createOwner(manager, id, {
          first_name,
          last_name,
          email,
          phone,
          password,
        });
      }

      const saved = await manager.getRepository(Restaurant).save(restaurant);
      return { ...this.withMrr(saved), owner: toOwnerSummary(savedOwner) };
    });
  }

  /**
   * Email and phone are both globally unique (email by product decision,
   * phone for phone+code mobile login). `self` is the owner being edited,
   * whose own current values don't count as a conflict.
   */
  private async assertOwnerContactAvailable(
    manager: EntityManager,
    owner: { email?: string; phone?: string },
    self?: User,
  ): Promise<void> {
    const userRepository = manager.getRepository(User);

    if (owner.email && owner.email !== self?.email) {
      const taken = await userRepository.findOne({ where: { email: owner.email } });
      if (taken && taken.id !== self?.id)
        throw new ConflictException('Cet email est déjà utilisé.');
    }
    if (owner.phone && owner.phone !== self?.phone) {
      const taken = await userRepository.findOne({ where: { phone: owner.phone } });
      if (taken && taken.id !== self?.id)
        throw new ConflictException('Ce numéro est déjà utilisé.');
    }
  }

  private async createOwner(
    manager: EntityManager,
    restaurantId: string,
    owner: CreateRestaurantOwnerDto,
  ): Promise<User> {
    return manager.getRepository(User).save({
      ...owner,
      password: await bcrypt.hash(owner.password, 10),
      accessCode: generateAccessCode(),
      role: USER_ROLES.OWNER,
      restaurantId,
      isActivate: true,
      isAdmin: false,
    });
  }

  /**
   * A restaurant's rooms, for printing one QR code per room from the Super
   * Admin restaurant list (cross-tenant: the caller has no tenant context).
   */
  async findEmplacements(id: string): Promise<Pick<Emplacement, 'id' | 'name' | 'menuId'>[]> {
    await this.findEntityOrFail(id);
    const rooms = await this.dataSource.getRepository(Emplacement).find({
      where: { restaurantId: id },
      order: { order: 'ASC', name: 'ASC' },
    });
    return rooms.map((room) => ({ id: room.id, name: room.name, menuId: room.menuId ?? null }));
  }

  /** Throws if `slug` is reserved or already taken by another (non-deleted) restaurant. */
  private async assertSlugAvailable(slug: string): Promise<string> {
    if (RESERVED_SLUGS.includes(slug)) {
      throw new BadRequestException(`Slug "${slug}" is reserved and cannot be used`);
    }

    const existing = await this.restaurantRepository.findOne({ where: { slug } });
    if (existing) {
      throw new ConflictException(`Restaurant with slug ${slug} already exists`);
    }

    return slug;
  }

  /** Derives a free, non-reserved slug from `name`, disambiguating with a numeric suffix on collision. */
  private async generateAvailableSlug(name: string): Promise<string> {
    const base = slugify(name) || 'restaurant';
    let candidate = base;
    let suffix = 2;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (!RESERVED_SLUGS.includes(candidate)) {
        const existing = await this.restaurantRepository.findOne({ where: { slug: candidate } });
        if (!existing) return candidate;
      }
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
  }

  async remove(id: string): Promise<void> {
    const restaurant = await this.findEntityOrFail(id);

    if (restaurant.logoObjectKey) {
      await this.deleteLogoObject(restaurant.id, restaurant.logoObjectKey);
    }

    await this.softDelete(id);
  }

  /**
   * Used by the public /r/:slug/... routes. Returns an identical NotFoundException
   * for "slug doesn't exist" and "slug exists but isn't active" — deliberately
   * indistinguishable so a probe can't learn whether a given restaurant exists.
   */
  async findActiveBySlugOrNotFound(slug: string): Promise<Restaurant> {
    const restaurant = await this.restaurantRepository.findOne({ where: { slug } });

    if (!restaurant || restaurant.status !== RESTAURANT_STATUS.ACTIVE) {
      throw new NotFoundException('Restaurant not found');
    }

    return restaurant;
  }

  /**
   * Restaurant is the tenant root itself, so the MinIO "tenant id" for
   * bucket-per-restaurant purposes is its own id, not a tenant-context value
   * (mirrors how impersonate() already uses restaurant.id directly).
   */
  async uploadLogo(id: string, file: Express.Multer.File): Promise<RestaurantWithMrr> {
    const restaurant = await this.findEntityOrFail(id);

    if (restaurant.logoObjectKey) {
      await this.deleteLogoObject(restaurant.id, restaurant.logoObjectKey);
    }

    const result = await this.minioService.uploadFile(
      restaurant.id,
      file,
      RESTAURANT_LOGO_UPLOAD_PATH,
    );

    restaurant.logoUrl = result.url;
    restaurant.logoObjectKey = result.objectKey;
    const saved = await this.restaurantRepository.save(restaurant);
    return this.withMrr(saved);
  }

  private async deleteLogoObject(restaurantId: string, objectKey: string): Promise<void> {
    try {
      await this.minioService.deleteFile(restaurantId, objectKey);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to delete MinIO logo object ${objectKey}: ${message}`);
    }
  }
}
