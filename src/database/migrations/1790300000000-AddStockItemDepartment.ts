import { MigrationInterface, QueryRunner } from 'typeorm';

/** Département (Cuisine, Bar…) d'un produit de stock, pour filtrer la liste. */
export class AddStockItemDepartment1790300000000 implements MigrationInterface {
  name = 'AddStockItemDepartment1790300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" ADD COLUMN "department_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "stock_items" ADD CONSTRAINT "FK_stock_items_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" DROP CONSTRAINT "FK_stock_items_department"`);
    await queryRunner.query(`ALTER TABLE "stock_items" DROP COLUMN "department_id"`);
  }
}
