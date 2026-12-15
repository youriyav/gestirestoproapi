import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records how each sale was paid (cash / mobile money / card), for the
 * owner dashboard's payment breakdown. Nullable: sales recorded before this
 * column — and sales still waiting in a phone's offline queue, sent by an
 * older app version — have no payment method.
 */
export class AddPaymentMethodToSales1789870000000 implements MigrationInterface {
  name = 'AddPaymentMethodToSales1789870000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sales" ADD COLUMN "payment_method" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sales" DROP COLUMN "payment_method"`);
  }
}
