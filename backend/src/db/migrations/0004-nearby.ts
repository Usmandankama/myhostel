import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Stations, universities and groceries around a property, looked up on OpenStreetMap by staff and kept
// here, so a residence page never waits for (or depends on) someone else's server.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE properties
      ADD COLUMN nearby            jsonb NOT NULL DEFAULT '[]',
      -- null: never looked up for the current coordinates
      ADD COLUMN nearby_updated_at timestamptz;
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`ALTER TABLE properties DROP COLUMN nearby, DROP COLUMN nearby_updated_at;`);
};
