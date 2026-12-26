import { MigrationInterface, QueryRunner } from 'typeorm';

const BASE_COLUMNS = `
  "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
  "deletedAt" TIMESTAMP,
  "createdBy" uuid,
  "updatedBy" uuid,
  "deletedBy" uuid`;

/**
 * Fiches techniques (recettes) des plats et inventaire physique.
 *
 * - recipe_ingredients : ce qu'une portion d'un plat consomme.
 * - stock_movements gagne menu_item_id / table_id / portions / settled_at pour
 *   suivre la consommation d'une table jusqu'à son paiement ou « Vider ».
 * - les quantités du stock central passent à 6 décimales (0,5 g sur un produit en kg).
 * - stock_counts / stock_count_lines : inventaires.
 */
export class CreateRecipesAndInventory1789940000000 implements MigrationInterface {
  name = 'CreateRecipesAndInventory1789940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" ALTER COLUMN "quantity_on_hand" TYPE numeric(14,6)`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ALTER COLUMN "quantity" TYPE numeric(14,6)`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ADD "menu_item_id" uuid`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ADD "table_id" uuid`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ADD "portions" integer`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ADD "settled_at" TIMESTAMP`);
    await queryRunner.query(
      `CREATE INDEX "IDX_stock_movements_table_open" ON "stock_movements" ("table_id") WHERE "settled_at" IS NULL AND "table_id" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "recipe_ingredients" (${BASE_COLUMNS},
        "restaurant_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "stock_item_id" uuid NOT NULL,
        "quantity" numeric(14,6) NOT NULL,
        "unit" character varying NOT NULL,
        CONSTRAINT "PK_recipe_ingredients" PRIMARY KEY ("id"),
        CONSTRAINT "FK_recipe_ingredients_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_recipe_ingredients_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_recipe_ingredients_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_recipe_ingredients_item_stock" ON "recipe_ingredients" ("menu_item_id", "stock_item_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "stock_counts" (${BASE_COLUMNS},
        "restaurant_id" uuid NOT NULL,
        "note" character varying,
        "created_by_user_id" uuid,
        CONSTRAINT "PK_stock_counts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_stock_counts_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_counts_user" FOREIGN KEY ("created_by_user_id") REFERENCES "users_table"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "stock_count_lines" (${BASE_COLUMNS},
        "stock_count_id" uuid NOT NULL,
        "stock_item_id" uuid NOT NULL,
        "theoretical_quantity" numeric(14,6) NOT NULL,
        "counted_quantity" numeric(14,6) NOT NULL,
        "difference" numeric(14,6) NOT NULL,
        CONSTRAINT "PK_stock_count_lines" PRIMARY KEY ("id"),
        CONSTRAINT "FK_stock_count_lines_count" FOREIGN KEY ("stock_count_id") REFERENCES "stock_counts"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_stock_count_lines_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "stock_count_lines"`);
    await queryRunner.query(`DROP TABLE "stock_counts"`);
    await queryRunner.query(`DROP TABLE "recipe_ingredients"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_stock_movements_table_open"`);
    await queryRunner.query(`ALTER TABLE "stock_movements" DROP COLUMN "settled_at"`);
    await queryRunner.query(`ALTER TABLE "stock_movements" DROP COLUMN "portions"`);
    await queryRunner.query(`ALTER TABLE "stock_movements" DROP COLUMN "table_id"`);
    await queryRunner.query(`ALTER TABLE "stock_movements" DROP COLUMN "menu_item_id"`);
    await queryRunner.query(`ALTER TABLE "stock_movements" ALTER COLUMN "quantity" TYPE numeric(12,3)`);
    await queryRunner.query(`ALTER TABLE "stock_items" ALTER COLUMN "quantity_on_hand" TYPE numeric(12,3)`);
  }
}
