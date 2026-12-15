import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-room menus. Adds:
 * - menus: named price lists per restaurant, exactly one `is_default` per
 *   restaurant (partial unique index, soft-delete aware);
 * - menu_entries: a dish's price/availability within one menu (hard-deleted
 *   config rows, so a plain unique index on (menu_id, menu_item_id));
 * - emplacements.menu_id: the menu a room sells from (null = default menu).
 *
 * Backfill keeps behavior strictly identical: every restaurant gets a default
 * "Menu principal" holding every current (non-deleted) dish at its current
 * price/availability/order, and no room is pointed at a menu explicitly.
 * menu_items.price / "isAvailable" are left in place (deprecated, kept in sync
 * with the default menu) until every client reads from menus.
 */
export class CreateMenusAndMenuEntries1789840000000 implements MigrationInterface {
  name = 'CreateMenusAndMenuEntries1789840000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "menus" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "name" character varying NOT NULL,
                "restaurant_id" uuid NOT NULL,
                "is_default" boolean NOT NULL DEFAULT false,
                "order" integer NOT NULL DEFAULT 0,
                CONSTRAINT "PK_menus" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "menus"
            ADD CONSTRAINT "FK_menus_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_menus_restaurant_name" ON "menus" ("restaurant_id", "name") WHERE "deletedAt" IS NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_menus_restaurant_default" ON "menus" ("restaurant_id") WHERE "is_default" = true AND "deletedAt" IS NULL
        `);

    await queryRunner.query(`
            CREATE TABLE "menu_entries" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "menu_id" uuid NOT NULL,
                "menu_item_id" uuid NOT NULL,
                "price" integer NOT NULL,
                "is_available" boolean NOT NULL DEFAULT true,
                "order" integer NOT NULL DEFAULT 0,
                CONSTRAINT "PK_menu_entries" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries"
            ADD CONSTRAINT "FK_menu_entries_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries"
            ADD CONSTRAINT "FK_menu_entries_menu" FOREIGN KEY ("menu_id") REFERENCES "menus"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries"
            ADD CONSTRAINT "FK_menu_entries_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_menu_entries_menu_item" ON "menu_entries" ("menu_id", "menu_item_id")
        `);

    await queryRunner.query(`
            ALTER TABLE "emplacements" ADD COLUMN "menu_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "emplacements"
            ADD CONSTRAINT "FK_emplacements_menu" FOREIGN KEY ("menu_id") REFERENCES "menus"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);

    // Backfill: one default menu per restaurant, holding every current dish
    // at its current price — the visible menu is unchanged.
    await queryRunner.query(`
            INSERT INTO "menus" ("restaurant_id", "name", "is_default", "order")
            SELECT "id", 'Menu principal', true, 0 FROM "restaurants"
        `);
    await queryRunner.query(`
            INSERT INTO "menu_entries" ("restaurant_id", "menu_id", "menu_item_id", "price", "is_available", "order")
            SELECT mi."restaurant_id", m."id", mi."id", mi."price", mi."isAvailable", mi."order"
            FROM "menu_items" mi
            INNER JOIN "menus" m ON m."restaurant_id" = mi."restaurant_id" AND m."is_default" = true
            WHERE mi."deletedAt" IS NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // menu_items.price / "isAvailable" are kept in sync with the default menu
    // while both exist, so dropping the menu tables loses no default prices.
    await queryRunner.query(`
            ALTER TABLE "emplacements" DROP CONSTRAINT "FK_emplacements_menu"
        `);
    await queryRunner.query(`
            ALTER TABLE "emplacements" DROP COLUMN "menu_id"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_menu_entries_menu_item"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries" DROP CONSTRAINT "FK_menu_entries_menu_item"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries" DROP CONSTRAINT "FK_menu_entries_menu"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_entries" DROP CONSTRAINT "FK_menu_entries_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "menu_entries"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_menus_restaurant_default"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_menus_restaurant_name"
        `);
    await queryRunner.query(`
            ALTER TABLE "menus" DROP CONSTRAINT "FK_menus_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "menus"
        `);
  }
}
