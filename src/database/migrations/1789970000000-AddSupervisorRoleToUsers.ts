import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the 'supervisor' role: a restaurant account whose access is defined
 * module by module by the owner — see PermissionsModule.
 */
export class AddSupervisorRoleToUsers1789970000000 implements MigrationInterface {
  name = 'AddSupervisorRoleToUsers1789970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TYPE "public"."users_table_role_enum" ADD VALUE IF NOT EXISTS 'supervisor'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres has no DROP VALUE — rebuild the enum type without 'supervisor'.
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
                'cashier',
                'stock_manager'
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
