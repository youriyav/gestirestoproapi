import { MigrationInterface, QueryRunner } from 'typeorm';

/** Permission grid per restaurant and role (supervisor accounts). */
export class CreateRolePermissions1789980000000 implements MigrationInterface {
  name = 'CreateRolePermissions1789980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "role_permissions" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "role" character varying(30) NOT NULL,
                "permissions" jsonb NOT NULL DEFAULT '{}',
                CONSTRAINT "PK_role_permissions" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "role_permissions"
            ADD CONSTRAINT "FK_role_permissions_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_role_permissions_restaurant_role" ON "role_permissions" ("restaurant_id", "role")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "role_permissions"
        `);
  }
}
