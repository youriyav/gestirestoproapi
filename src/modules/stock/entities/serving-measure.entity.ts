import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

/** Mesure de vente au détail d'un restaurant (shot, baby, verre) : un nom et un volume. */
@Entity({ name: 'serving_measures' })
@Index(['restaurantId', 'name'], { unique: true, where: '"deletedAt" IS NULL' })
export class ServingMeasure extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ type: 'varchar', length: 30 })
  name: string;

  @Column({ name: 'volume_cl', type: 'decimal', precision: 8, scale: 2, transformer: decimalTransformer })
  volumeCl: number;
}
