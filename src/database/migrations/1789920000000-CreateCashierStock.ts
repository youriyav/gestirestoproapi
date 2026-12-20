import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dotation de stock par caissier : le propriétaire / gestionnaire attribue
 * des produits de stock à un caissier (qui sortent du stock central), et les
 * ventes du caissier se déduisent de SA dotation, plus du stock central.
 *
 * - cashier_stock : solde courant par (caissier, produit), peut être négatif.
 * - cashier_stock_movements : journal (attribution / retour / vente).
 * - stock_movements.type gagne 'attribution' et 'retour' (côté stock central).
 */
export class CreateCashierStock1789920000000 implements MigrationInterface {
  name = 'CreateCashierStock1789920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."stock_movements_type_enum" ADD VALUE IF NOT EXISTS 'attribution'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."stock_movements_type_enum" ADD VALUE IF NOT EXISTS 'retour'`,
    );

    await queryRunner.query(`
            CREATE TABLE "cashier_stock" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "cashier_id" uuid NOT NULL,
                "stock_item_id" uuid NOT NULL,
                "quantity" numeric(12,3) NOT NULL DEFAULT 0,
                CONSTRAINT "PK_cashier_stock" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock"
            ADD CONSTRAINT "FK_cashier_stock_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock"
            ADD CONSTRAINT "FK_cashier_stock_cashier" FOREIGN KEY ("cashier_id") REFERENCES "users_table"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock"
            ADD CONSTRAINT "FK_cashier_stock_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_cashier_stock_cashier_item" ON "cashier_stock" ("cashier_id", "stock_item_id")
        `);

    await queryRunner.query(`
            CREATE TYPE "public"."cashier_stock_movements_type_enum" AS ENUM('attribution', 'retour', 'vente')
        `);
    await queryRunner.query(`
            CREATE TABLE "cashier_stock_movements" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "cashier_id" uuid NOT NULL,
                "stock_item_id" uuid NOT NULL,
                "type" "public"."cashier_stock_movements_type_enum" NOT NULL,
                "quantity" numeric(12,3) NOT NULL,
                "sale_id" uuid,
                "reason" character varying,
                "created_by_user_id" uuid,
                CONSTRAINT "PK_cashier_stock_movements" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock_movements"
            ADD CONSTRAINT "FK_cashier_stock_movements_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock_movements"
            ADD CONSTRAINT "FK_cashier_stock_movements_cashier" FOREIGN KEY ("cashier_id") REFERENCES "users_table"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "cashier_stock_movements"
            ADD CONSTRAINT "FK_cashier_stock_movements_stock_item" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_cashier_stock_movements_cashier" ON "cashier_stock_movements" ("cashier_id", "createdAt")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "cashier_stock_movements"`);
    await queryRunner.query(`DROP TYPE "public"."cashier_stock_movements_type_enum"`);
    await queryRunner.query(`DROP TABLE "cashier_stock"`);
    // Les valeurs 'attribution' / 'retour' de stock_movements_type_enum restent :
    // PostgreSQL ne sait pas retirer une valeur d'un enum.
  }
}
