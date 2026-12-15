import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Menus get their own categories: menu_category_links says which categories
 * each menu shows (a category can be in several menus).
 *
 * Backfill keeps what's visible today: the default menu gets every current
 * category (it showed them all), every other menu gets the categories of its
 * dishes.
 */
export class CreateMenuCategoryLinks1789860000000 implements MigrationInterface {
  name = 'CreateMenuCategoryLinks1789860000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "menu_category_links" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "menu_id" uuid NOT NULL,
                "category_id" uuid NOT NULL,
                "order" integer NOT NULL DEFAULT 0,
                CONSTRAINT "PK_menu_category_links" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links"
            ADD CONSTRAINT "FK_menu_category_links_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links"
            ADD CONSTRAINT "FK_menu_category_links_menu" FOREIGN KEY ("menu_id") REFERENCES "menus"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links"
            ADD CONSTRAINT "FK_menu_category_links_category" FOREIGN KEY ("category_id") REFERENCES "menu_categories"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_menu_category_links_menu_category" ON "menu_category_links" ("menu_id", "category_id")
        `);

    // Default menus: every current category.
    await queryRunner.query(`
            INSERT INTO "menu_category_links" ("restaurant_id", "menu_id", "category_id", "order")
            SELECT m."restaurant_id", m."id", c."id", c."order"
            FROM "menus" m
            INNER JOIN "menu_categories" c ON c."restaurant_id" = m."restaurant_id" AND c."deletedAt" IS NULL
            WHERE m."is_default" = true AND m."deletedAt" IS NULL
        `);
    // Other menus: the categories of their dishes.
    await queryRunner.query(`
            INSERT INTO "menu_category_links" ("restaurant_id", "menu_id", "category_id", "order")
            SELECT DISTINCT m."restaurant_id", m."id", c."id", c."order"
            FROM "menus" m
            INNER JOIN "menu_entries" e ON e."menu_id" = m."id"
            INNER JOIN "menu_items" mi ON mi."id" = e."menu_item_id" AND mi."deletedAt" IS NULL
            INNER JOIN "menu_categories" c ON c."id" = mi."category_id" AND c."deletedAt" IS NULL
            WHERE m."is_default" = false AND m."deletedAt" IS NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "UQ_menu_category_links_menu_category"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links" DROP CONSTRAINT "FK_menu_category_links_category"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links" DROP CONSTRAINT "FK_menu_category_links_menu"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_category_links" DROP CONSTRAINT "FK_menu_category_links_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "menu_category_links"
        `);
  }
}
