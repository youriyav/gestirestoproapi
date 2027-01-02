import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, Repository } from 'typeorm';
import { ServingMeasure } from './entities/serving-measure.entity';
import { CreateServingMeasureDto } from './dto/create-serving-measure.dto';
import { UpdateServingMeasureDto } from './dto/update-serving-measure.dto';
import { MEASURE_UNIT } from '@shared/utils/units';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

/** Created with every restaurant (and backfilled by the AddServingMeasures migration). */
export const DEFAULT_SERVING_MEASURES: Pick<ServingMeasure, 'name' | 'volumeCl'>[] = [
  { name: 'Baby', volumeCl: 2 },
  { name: 'Verre', volumeCl: 4 },
  { name: 'Verre de vin', volumeCl: 12.5 },
];

@Injectable()
export class ServingMeasuresService extends TenantScopedBaseService<ServingMeasure> {
  constructor(
    @InjectRepository(ServingMeasure)
    private readonly measureRepository: Repository<ServingMeasure>,
    tenantContext: TenantContextService,
  ) {
    super(measureRepository, tenantContext);
  }

  async findAll(): Promise<ServingMeasure[]> {
    return this.findAllScoped(undefined, { order: { volumeCl: 'ASC', name: 'ASC' } });
  }

  async create(dto: CreateServingMeasureDto): Promise<ServingMeasure> {
    await this.assertNameAvailable(dto.name);
    return this.saveScoped(dto);
  }

  async update(id: string, dto: UpdateServingMeasureDto): Promise<ServingMeasure> {
    if (dto.name !== undefined) await this.assertNameAvailable(dto.name, id);
    return this.updateScoped(id, dto);
  }

  /**
   * Suppression réelle : le FK (ON DELETE SET NULL) remet les bouteilles en cl.
   * Les quantités, comptées en bouteilles, ne changent pas.
   */
  async remove(id: string): Promise<void> {
    await this.findOneScopedOrFail(id);
    await this.assertNotInRecipes(id);
    await this.measureRepository.delete({ id, restaurantId: this.tenantContext.getRestaurantIdOrThrow() });
  }

  /** Inside the restaurant-creation transaction (no tenant context yet). */
  async createDefaults(manager: EntityManager, restaurantId: string): Promise<void> {
    const repository = manager.getRepository(ServingMeasure);
    await repository.save(
      DEFAULT_SERVING_MEASURES.map((measure) => repository.create({ ...measure, restaurantId })),
    );
  }

  /** Sans sa mesure, une ligne « 2 shots » ne serait plus décomptée. */
  private async assertNotInRecipes(id: string): Promise<void> {
    const dishes: { name: string }[] = await this.measureRepository.manager.query(
      'SELECT DISTINCT mi."name" FROM "recipe_ingredients" ri ' +
        'JOIN "menu_items" mi ON mi."id" = ri."menu_item_id" AND mi."deletedAt" IS NULL ' +
        'JOIN "stock_items" si ON si."id" = ri."stock_item_id" AND si."deletedAt" IS NULL ' +
        'WHERE si."serving_measure_id" = $1 AND ri."unit" = $2 ORDER BY mi."name"',
      [id, MEASURE_UNIT],
    );
    if (dishes.length > 0) {
      throw new ConflictException(
        `Cette mesure est utilisée dans la recette de : ${dishes.map((dish) => dish.name).join(', ')}. Changez d'abord leur unité.`,
      );
    }
  }

  private async assertNameAvailable(name: string, exceptId?: string): Promise<void> {
    const existing = await this.measureRepository.findOne({
      where: { ...this.scope(), name, ...(exceptId ? { id: Not(exceptId) } : {}) },
    });
    if (existing) throw new ConflictException(`Une mesure « ${name} » existe déjà.`);
  }
}
