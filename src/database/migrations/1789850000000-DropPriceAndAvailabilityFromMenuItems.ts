import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-room menus, cleanup: menu_entries is now the only home of a dish's
 * price and availability, so the deprecated menu_items.price / "isAvailable"
 * (kept in sync with the default menu since 1789840000000) are dropped.
 *
 * Safety net first: a restaurant created after 1789840000000 whose default
 * menu was never materialized (it's created lazily) gets one now, holding all
 * its dishes at their last mirrored price — otherwise those prices would be
 * lost with the columns.
 *
 * down() re-adds the columns and mirrors the default menu back onto them
 * (a dish absent from the default menu takes its price from another menu,
 * or 0, and is marked unavailable — what the transition sync did).
 */
export class DropPriceAndAvailabilityFromMenuItems1789850000000 implements MigrationInterface {
  name = 'DropPriceAndAvailabilityFromMenuItems1789850000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            INSERT INTO "menus" ("restaurant_id", "name", "is_default", "order")
            SELECT DISTINCT mi."restaurant_id", 'Menu principal', true, 0
            FROM "menu_items" mi
            WHERE mi."deletedAt" IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM "menus" m
                WHERE m."restaurant_id" = mi."restaurant_id" AND m."is_default" = true AND m."deletedAt" IS NULL
              )
        `);
    await queryRunner.query(`
            INSERT INTO "menu_entries" ("restaurant_id", "menu_id", "menu_item_id", "price", "is_available", "order")
            SELECT mi."restaurant_id", m."id", mi."id", mi."price", mi."isAvailable", mi."order"
            FROM "menu_items" mi
            INNER JOIN "menus" m
              ON m."restaurant_id" = mi."restaurant_id" AND m."is_default" = true AND m."deletedAt" IS NULL
            WHERE mi."deletedAt" IS NULL
              AND NOT EXISTS (SELECT 1 FROM "menu_entries" e WHERE e."menu_id" = m."id")
        `);

    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP COLUMN "price"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP COLUMN "isAvailable"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "menu_items" ADD COLUMN "price" integer NOT NULL DEFAULT 0
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" ADD COLUMN "isAvailable" boolean NOT NULL DEFAULT false
        `);

    // Any menu's price first (lowest menu order), then the default menu's
    // price and availability on top.
    await queryRunner.query(`
            UPDATE "menu_items" mi
            SET "price" = sub."price"
            FROM (
              SELECT DISTINCT ON (e."menu_item_id") e."menu_item_id", e."price"
              FROM "menu_entries" e
              INNER JOIN "menus" m ON m."id" = e."menu_id" AND m."deletedAt" IS NULL
              ORDER BY e."menu_item_id", m."order", m."createdAt"
            ) sub
            WHERE sub."menu_item_id" = mi."id"
        `);
    await queryRunner.query(`
            UPDATE "menu_items" mi
            SET "price" = e."price", "isAvailable" = e."is_available"
            FROM "menu_entries" e
            INNER JOIN "menus" m ON m."id" = e."menu_id" AND m."is_default" = true AND m."deletedAt" IS NULL
            WHERE e."menu_item_id" = mi."id"
        `);

    await queryRunner.query(`
            ALTER TABLE "menu_items" ALTER COLUMN "price" DROP DEFAULT
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" ALTER COLUMN "isAvailable" SET DEFAULT true
        `);
  }
}
