import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { StockItemKind } from '../../../shared/enums/stock-item-kind';
import { ServingMeasure } from './serving-measure.entity';
import { Department } from '../../departments/entities/department.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

@Entity({ name: 'stock_items' })
@Index(['restaurantId', 'name'], { unique: true, where: '"deletedAt" IS NULL' })
export class StockItem extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column()
  name: string;

  @Column()
  unit: string;

  @Column({ type: 'varchar', default: StockItemKind.FINISHED })
  kind: StockItemKind;

  // Only ever changes via a StockMovement (see StockService.applyMovement) —
  // never written directly by create()/update().
  @Column({
    name: 'quantity_on_hand',
    type: 'decimal',
    precision: 14,
    scale: 6,
    default: 0,
    transformer: decimalTransformer,
  })
  quantityOnHand: number;

  @Column({
    name: 'alert_threshold',
    type: 'decimal',
    precision: 12,
    scale: 3,
    default: 0,
    transformer: decimalTransformer,
  })
  alertThreshold: number;

  @Column({
    name: 'cost_per_unit',
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  costPerUnit?: number | null;

  // Contenance d'une bouteille (whisky, vin) : le produit est alors compté en
  // bouteilles, et les articles du menu en sortent une dose en cl.
  @Column({
    name: 'container_volume_cl',
    type: 'decimal',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  containerVolumeCl?: number | null;

  // Mesure dans laquelle la bouteille se saisit et s'affiche ; null = cl.
  // Relation jamais `eager` : les mouvements verrouillent la ligne (FOR UPDATE).
  @Column({ name: 'serving_measure_id', type: 'uuid', nullable: true })
  servingMeasureId?: string | null;

  // Mesures que donne une bouteille (18 shots) ; null = contenance ÷ volume de la mesure.
  @Column({
    name: 'servings_per_bottle',
    type: 'decimal',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  servingsPerBottle?: number | null;

  @ManyToOne(() => ServingMeasure, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'serving_measure_id' })
  servingMeasure?: ServingMeasure | null;

  // Cuisine, Bar… : pour filtrer le stock. Facultatif.
  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId?: string | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department?: Department | null;
}
