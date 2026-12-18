import { Umzug, SequelizeStorage } from "umzug";
import { sequelize } from "./sequelize";

const dir = import.meta.dir.replace(/\\/g, "/");

const fileNames = (folder: string) => [...new Bun.Glob("*.ts").scanSync({ cwd: `${dir}/${folder}` })].sort();

const load = (folder: string) => async () =>
  Promise.all(
    fileNames(folder).map(async (name) => {
      const mod = await import(`${dir}/${folder}/${name}`);
      return { name, up: mod.up, down: mod.down };
    }),
  );

// Each storage needs its own model name: with the default, both record into the same table.
export const migrator = new Umzug({
  migrations: load("migrations"),
  context: sequelize.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize, tableName: "schema_migrations", modelName: "SchemaMigration" }),
  logger: console,
});

export const seeder = new Umzug({
  migrations: load("seeders"),
  context: sequelize.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize, tableName: "schema_seeds", modelName: "SchemaSeed" }),
  logger: console,
});

/**
 * Databases set up before the fix above have their seeds recorded in schema_migrations.
 * Moves those records to schema_seeds so seeds don't run twice. Safe to run every time.
 */
export async function moveMisfiledSeeds() {
  const [tables] = await sequelize.query(`SELECT to_regclass('schema_migrations') IS NOT NULL AS present`);
  if (!(tables as { present: boolean }[])[0]?.present) return;
  const seeds = fileNames("seeders");
  const migrations = new Set(fileNames("migrations"));
  // A name used by both a migration and a seed is the migration's
  const misfiled = seeds.filter((name) => !migrations.has(name));
  if (!misfiled.length) return;
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(`CREATE TABLE IF NOT EXISTS schema_seeds (name varchar(255) PRIMARY KEY)`, { transaction });
    await sequelize.query(
      `WITH moved AS (DELETE FROM schema_migrations WHERE name IN (:misfiled) RETURNING name)
       INSERT INTO schema_seeds (name) SELECT name FROM moved ON CONFLICT DO NOTHING`,
      { replacements: { misfiled }, transaction },
    );
  });
}
