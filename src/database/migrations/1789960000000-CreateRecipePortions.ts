import { MigrationInterface, QueryRunner } from 'typeorm';

/** Portions dérivées : « 1/2 poulet » reprend la recette du poulet entier × 0,5. */
export class CreateRecipePortions1789960000000 implements MigrationInterface {
  name = 'CreateRecipePortions1789960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "recipe_portions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "createdBy" uuid,
        "updatedBy" uuid,
        "deletedBy" uuid,
        "restaurant_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "base_menu_item_id" uuid NOT NULL,
        "factor" numeric(8,4) NOT NULL,
        CONSTRAINT "PK_recipe_portions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_recipe_portions_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_recipe_portions_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_recipe_portions_base" FOREIGN KEY ("base_menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_recipe_portions_menu_item" ON "recipe_portions" ("menu_item_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "recipe_portions"`);
  }
}
