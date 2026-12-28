import { MigrationInterface, QueryRunner } from 'typeorm';

/** Entête et bas de page des tickets imprimés ; NULL = rendu par défaut. */
export class AddTicketSettingsToRestaurants1789990000000 implements MigrationInterface {
  name = 'AddTicketSettingsToRestaurants1789990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "restaurants" ADD COLUMN "ticket_settings" jsonb
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "restaurants" DROP COLUMN "ticket_settings"
        `);
  }
}
