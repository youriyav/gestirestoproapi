import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vente au baby / au verre / à la bouteille : contenance d'une bouteille sur le
 * produit de stock, dose sur l'article du menu, et 6 décimales pour les
 * fractions de bouteille (2 cl sur 70 cl = 0,028571).
 */
export class AddBottleServings1790000000000 implements MigrationInterface {
  name = 'AddBottleServings1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" ADD "container_volume_cl" numeric(8,2)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD "stock_serving_cl" numeric(8,2)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ALTER COLUMN "stock_quantity_per_sale" TYPE numeric(14,6)`);
    await queryRunner.query(`ALTER TABLE "cashier_stock" ALTER COLUMN "quantity" TYPE numeric(14,6)`);
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" ALTER COLUMN "quantity" TYPE numeric(14,6)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" ALTER COLUMN "quantity" TYPE numeric(12,3)`);
    await queryRunner.query(`ALTER TABLE "cashier_stock" ALTER COLUMN "quantity" TYPE numeric(12,3)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ALTER COLUMN "stock_quantity_per_sale" TYPE numeric(12,3)`);
    await queryRunner.query(`ALTER TABLE "menu_items" DROP COLUMN "stock_serving_cl"`);
    await queryRunner.query(`ALTER TABLE "stock_items" DROP COLUMN "container_volume_cl"`);
  }
}
