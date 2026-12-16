import { Umzug, SequelizeStorage } from "umzug";
import { sequelize } from "./sequelize";

const dir = import.meta.dir.replace(/\\/g, "/");

const load = (folder: string) => async () => {
  const glob = new Bun.Glob("*.ts");
  const files = [...glob.scanSync({ cwd: `${dir}/${folder}` })].sort();
  return Promise.all(
    files.map(async (name) => {
      const mod = await import(`${dir}/${folder}/${name}`);
      return { name, up: mod.up, down: mod.down };
    }),
  );
};

export const migrator = new Umzug({
  migrations: load("migrations"),
  context: sequelize.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize, tableName: "schema_migrations" }),
  logger: console,
});

export const seeder = new Umzug({
  migrations: load("seeders"),
  context: sequelize.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize, tableName: "schema_seeds" }),
  logger: console,
});
