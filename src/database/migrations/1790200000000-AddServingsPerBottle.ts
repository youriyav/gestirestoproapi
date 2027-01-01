import { MigrationInterface, QueryRunner } from 'typeorm';

/** Nombre de mesures de détail (shots…) que donne une bouteille, saisi sur chaque produit. */
export class AddServingsPerBottle1790200000000 implements MigrationInterface {
  name = 'AddServingsPerBottle1790200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" ADD COLUMN "servings_per_bottle" numeric(8,2)`);
    await queryRunner.query(
      `ALTER TABLE "stock_items" ADD CONSTRAINT "CHK_stock_items_servings_per_bottle" CHECK ("servings_per_bottle" > 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" DROP CONSTRAINT "CHK_stock_items_servings_per_bottle"`);
    await queryRunner.query(`ALTER TABLE "stock_items" DROP COLUMN "servings_per_bottle"`);
  }
}
