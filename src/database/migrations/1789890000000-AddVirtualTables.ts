import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Virtual tables: created from the till to serve a second customer on a real
 * table (parent_table_id set, e.g. "T3-B") or a standalone counter/take-away
 * ticket (parent_table_id null). They reuse the whole order/addition/sale
 * flow, which is keyed by table id, and are soft-deleted once paid or
 * cleared. Existing rows are all real tables, hence the false default.
 */
export class AddVirtualTables1789890000000 implements MigrationInterface {
  name = 'AddVirtualTables1789890000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tables"
            ADD "is_virtual" boolean NOT NULL DEFAULT false,
            ADD "parent_table_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "tables"
            ADD CONSTRAINT "FK_tables_parent_table" FOREIGN KEY ("parent_table_id") REFERENCES "tables"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tables" DROP CONSTRAINT "FK_tables_parent_table"`);
    await queryRunner.query(`
            ALTER TABLE "tables"
            DROP COLUMN "parent_table_id",
            DROP COLUMN "is_virtual"
        `);
  }
}
