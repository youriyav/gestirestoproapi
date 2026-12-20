import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La dotation baisse dès qu'un caissier ajoute un produit à une table (et
 * remonte au retrait) : ces mouvements « réservés » sont liés à la table
 * (`table_id`) jusqu'à ce que le paiement ou « Vider » les solde
 * (`settled_at`), pour qu'un produit ne soit jamais décompté deux fois.
 */
export class AddCashierStockReservations1789930000000 implements MigrationInterface {
  name = 'AddCashierStockReservations1789930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."cashier_stock_movements_type_enum" ADD VALUE IF NOT EXISTS 'commande'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."cashier_stock_movements_type_enum" ADD VALUE IF NOT EXISTS 'annulation'`,
    );
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" ADD "table_id" uuid`);
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" ADD "settled_at" TIMESTAMP`);
    await queryRunner.query(
      `CREATE INDEX "IDX_cashier_stock_movements_table_open" ON "cashier_stock_movements" ("table_id") WHERE "settled_at" IS NULL AND "table_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_cashier_stock_movements_table_open"`);
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" DROP COLUMN "settled_at"`);
    await queryRunner.query(`ALTER TABLE "cashier_stock_movements" DROP COLUMN "table_id"`);
    // Les valeurs d'enum 'commande' et 'annulation' ne peuvent pas être retirées.
  }
}
