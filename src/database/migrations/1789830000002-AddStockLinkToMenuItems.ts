import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Links a menu item to at most one stock item (simple stock tracking, no
 * multi-ingredient recipes) plus how much of it one sale consumes. Both
 * nullable: a dish with no stock_item_id is simply untracked, a normal case,
 * not an error. ON DELETE SET NULL — deleting a stock item must never block
 * deleting/editing the dish it happened to be linked to, just unlink it.
 */
export class AddStockLinkToMenuItems1789830000002 implements MigrationInterface {
  name = 'AddStockLinkToMenuItems1789830000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "menu_items" ADD COLUMN "stock_item_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" ADD COLUMN "stock_quantity_per_sale" numeric(12,3) NOT NULL DEFAULT 1
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items"
            ADD CONSTRAINT "FK_menu_items_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP CONSTRAINT "FK_menu_items_stock_item"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP COLUMN "stock_quantity_per_sale"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP COLUMN "stock_item_id"
        `);
  }
}
