import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates stock_items (simple per-product stock levels) and stock_movements
 * (an insert-only log of receptions/pertes/ajustements/ventes against a
 * stock item — see StockService.applyMovement). quantity_on_hand only ever
 * changes through a movement row, never written directly.
 */
export class CreateStock1789830000001 implements MigrationInterface {
  name = 'CreateStock1789830000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "stock_items" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "name" character varying NOT NULL,
                "unit" character varying NOT NULL,
                "quantity_on_hand" numeric(12,3) NOT NULL DEFAULT 0,
                "alert_threshold" numeric(12,3) NOT NULL DEFAULT 0,
                "cost_per_unit" numeric(12,2),
                CONSTRAINT "PK_stock_items" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_items"
            ADD CONSTRAINT "FK_stock_items_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_stock_items_restaurant_name" ON "stock_items" ("restaurant_id", "name") WHERE "deletedAt" IS NULL
        `);

    await queryRunner.query(`
            CREATE TYPE "public"."stock_movements_type_enum" AS ENUM('vente', 'reception', 'perte', 'ajustement')
        `);
    await queryRunner.query(`
            CREATE TABLE "stock_movements" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "stock_item_id" uuid NOT NULL,
                "type" "public"."stock_movements_type_enum" NOT NULL,
                "quantity" numeric(12,3) NOT NULL,
                "reason" character varying,
                "created_by_user_id" uuid,
                CONSTRAINT "PK_stock_movements" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_movements"
            ADD CONSTRAINT "FK_stock_movements_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_movements"
            ADD CONSTRAINT "FK_stock_movements_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_movements"
            ADD CONSTRAINT "FK_stock_movements_created_by_user" FOREIGN KEY ("created_by_user_id") REFERENCES "users_table"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "stock_movements" DROP CONSTRAINT "FK_stock_movements_created_by_user"
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_movements" DROP CONSTRAINT "FK_stock_movements_stock_item"
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_movements" DROP CONSTRAINT "FK_stock_movements_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "stock_movements"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."stock_movements_type_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_stock_items_restaurant_name"
        `);
    await queryRunner.query(`
            ALTER TABLE "stock_items" DROP CONSTRAINT "FK_stock_items_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "stock_items"
        `);
  }
}
