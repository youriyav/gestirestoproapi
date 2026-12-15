import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the expenses table — money a cashier takes out of the till
 * (amount + reason), shown to the owner and subtracted from revenue on the
 * dashboard. clientId is the mobile idempotency key (offline retry queue),
 * enforced by the soft-delete-aware partial unique index, same pattern as
 * UQ_sales_restaurant_client. The (restaurant_id, spent_at) index serves the
 * per-day list and the dashboard period sums.
 */
export class CreateExpenses1789900000000 implements MigrationInterface {
  name = 'CreateExpenses1789900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "expenses" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "client_id" character varying NOT NULL,
                "cashier_id" uuid,
                "amount" integer NOT NULL,
                "reason" character varying(255) NOT NULL,
                "spent_at" TIMESTAMP NOT NULL,
                CONSTRAINT "PK_expenses" PRIMARY KEY ("id"),
                CONSTRAINT "CHK_expenses_amount_positive" CHECK ("amount" > 0)
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "expenses"
            ADD CONSTRAINT "FK_expenses_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "expenses"
            ADD CONSTRAINT "FK_expenses_cashier" FOREIGN KEY ("cashier_id") REFERENCES "users_table"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_expenses_restaurant_client" ON "expenses" ("restaurant_id", "client_id") WHERE "deletedAt" IS NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_expenses_restaurant_spent_at" ON "expenses" ("restaurant_id", "spent_at")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "IDX_expenses_restaurant_spent_at"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_expenses_restaurant_client"
        `);
    await queryRunner.query(`
            ALTER TABLE "expenses" DROP CONSTRAINT "FK_expenses_cashier"
        `);
    await queryRunner.query(`
            ALTER TABLE "expenses" DROP CONSTRAINT "FK_expenses_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "expenses"
        `);
  }
}
