import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Departments (Cuisine, Bar, …): a restaurant's preparation/revenue
 * stations. A menu category points to one and its dishes inherit it; a dish
 * may override it (menu_items.department_id). Departments with
 * prints_ticket get a preparation ticket printed at the till.
 *
 * table_order_items.department_id only carries the department the cashier
 * picked for an off-menu line (a menu dish's department comes from the
 * menu). sale_items snapshots the department (id + name) at sale time, so
 * revenue per department never moves when a category is later reassigned.
 *
 * Every existing restaurant gets the two default departments; existing
 * categories stay unassigned until the owner classifies them.
 */
export class AddDepartments1789910000000 implements MigrationInterface {
  name = 'AddDepartments1789910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "departments" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "name" character varying(50) NOT NULL,
                "prints_ticket" boolean NOT NULL DEFAULT false,
                "order" integer NOT NULL DEFAULT 0,
                CONSTRAINT "PK_departments" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "departments"
            ADD CONSTRAINT "FK_departments_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_departments_restaurant_name" ON "departments" ("restaurant_id", "name") WHERE "deletedAt" IS NULL
        `);
    await queryRunner.query(`
            INSERT INTO "departments" ("restaurant_id", "name", "prints_ticket", "order")
            SELECT r."id", d."name", d."prints_ticket", d."order"
            FROM "restaurants" r
            CROSS JOIN (VALUES ('Cuisine', true, 0), ('Bar', false, 1)) AS d("name", "prints_ticket", "order")
        `);

    await queryRunner.query(`
            ALTER TABLE "menu_categories" ADD COLUMN "department_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_categories"
            ADD CONSTRAINT "FK_menu_categories_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" ADD COLUMN "department_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items"
            ADD CONSTRAINT "FK_menu_items_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "table_order_items" ADD COLUMN "department_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "sale_items" ADD COLUMN "department_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "sale_items" ADD COLUMN "department_name" character varying(50)
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "sale_items" DROP COLUMN "department_name"
        `);
    await queryRunner.query(`
            ALTER TABLE "sale_items" DROP COLUMN "department_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "table_order_items" DROP COLUMN "department_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP CONSTRAINT "FK_menu_items_department"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_items" DROP COLUMN "department_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_categories" DROP CONSTRAINT "FK_menu_categories_department"
        `);
    await queryRunner.query(`
            ALTER TABLE "menu_categories" DROP COLUMN "department_id"
        `);
    await queryRunner.query(`
            DROP INDEX "UQ_departments_restaurant_name"
        `);
    await queryRunner.query(`
            ALTER TABLE "departments" DROP CONSTRAINT "FK_departments_restaurant"
        `);
    await queryRunner.query(`
            DROP TABLE "departments"
        `);
  }
}
