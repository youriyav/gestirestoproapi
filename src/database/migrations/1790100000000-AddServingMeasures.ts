import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mesures de vente au détail propres à chaque restaurant (shot, baby, verre),
 * et mesure choisie par bouteille (vide = cl). Chaque restaurant existant
 * reçoit les trois formats proposés jusqu'ici par la console.
 */
export class AddServingMeasures1790100000000 implements MigrationInterface {
  name = 'AddServingMeasures1790100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "serving_measures" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                "deletedAt" TIMESTAMP,
                "createdBy" uuid,
                "updatedBy" uuid,
                "deletedBy" uuid,
                "restaurant_id" uuid NOT NULL,
                "name" character varying(30) NOT NULL,
                "volume_cl" numeric(8,2) NOT NULL,
                CONSTRAINT "PK_serving_measures" PRIMARY KEY ("id"),
                CONSTRAINT "CHK_serving_measures_volume" CHECK ("volume_cl" > 0)
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "serving_measures"
            ADD CONSTRAINT "FK_serving_measures_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_serving_measures_restaurant_name" ON "serving_measures" ("restaurant_id", "name") WHERE "deletedAt" IS NULL
        `);
    await queryRunner.query(`
            INSERT INTO "serving_measures" ("restaurant_id", "name", "volume_cl")
            SELECT r."id", m."name", m."volume_cl"
            FROM "restaurants" r
            CROSS JOIN (VALUES ('Baby', 2), ('Verre', 4), ('Verre de vin', 12.5)) AS m("name", "volume_cl")
        `);
    await queryRunner.query(`ALTER TABLE "stock_items" ADD COLUMN "serving_measure_id" uuid`);
    await queryRunner.query(`
            ALTER TABLE "stock_items"
            ADD CONSTRAINT "FK_stock_items_serving_measure" FOREIGN KEY ("serving_measure_id") REFERENCES "serving_measures"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "stock_items" DROP CONSTRAINT "FK_stock_items_serving_measure"`);
    await queryRunner.query(`ALTER TABLE "stock_items" DROP COLUMN "serving_measure_id"`);
    await queryRunner.query(`DROP TABLE "serving_measures"`);
  }
}
