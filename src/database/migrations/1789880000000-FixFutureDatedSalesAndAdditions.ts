import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Repairs sales and additions dated after the server received them — only
 * possible when the phone's clock or timezone was wrong (sent as local time
 * without an offset, a phone set to UTC+8 dated a sale 8 hours ahead, out of
 * every dashboard period). Such rows get the time the server received them.
 *
 * "createdAt" is written by Postgres now() (UTC session), while printed_at is
 * written by Node in its own timezone — hence the offset, taken from the
 * Node process running this migration (the same one that runs the API).
 * Rows printed before being received (sent later from the offline queue) are
 * left untouched. Data fix: down() can't restore the wrong times, and doesn't.
 */
export class FixFutureDatedSalesAndAdditions1789880000000 implements MigrationInterface {
  name = 'FixFutureDatedSalesAndAdditions1789880000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const nodeOffsetMinutes = -new Date().getTimezoneOffset();
    for (const table of ['sales', 'additions']) {
      await queryRunner.query(
        `UPDATE "${table}"
            SET "printed_at" = "createdAt" + make_interval(mins => $1::int)
          WHERE "printed_at" > "createdAt" + make_interval(mins => $1::int + 5)`,
        [nodeOffsetMinutes],
      );
    }
  }

  public async down(): Promise<void> {
    // Irreversible data fix (see above).
  }
}
