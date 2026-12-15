import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the 'stock_manager' role, used by restaurant personnel who manage
 * stock items/movements — see StockModule.
 */
export class AddStockManagerRoleToUsers1789830000000 implements MigrationInterface {
  name = 'AddStockManagerRoleToUsers1789830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TYPE "public"."users_table_role_enum" ADD VALUE IF NOT EXISTS 'stock_manager'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres has no DROP VALUE — rebuild the enum type without 'stock_manager'.
    await queryRunner.query(`
            ALTER TYPE "public"."users_table_role_enum" RENAME TO "users_table_role_enum_old"
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."users_table_role_enum" AS ENUM(
                'super_admin',
                'admin',
                'staff',
                'owner',
                'member',
                'user',
                'server',
                'cashier'
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "users_table"
            ALTER COLUMN "role" TYPE "public"."users_table_role_enum" USING "role"::text::"public"."users_table_role_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."users_table_role_enum_old"
        `);
  }
}
