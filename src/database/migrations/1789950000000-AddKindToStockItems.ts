import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sépare les ingrédients de cuisine des produits finis. Les produits existants
 * sont des boissons : « finished » par défaut.
 */
export class AddKindToStockItems1789950000000 implements MigrationInterface {
  name = 'AddKindToStockItems1789950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "stock_items" ADD "kind" character varying NOT NULL DEFAULT 'finished'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" DROP COLUMN "kind"`);
  }
}
