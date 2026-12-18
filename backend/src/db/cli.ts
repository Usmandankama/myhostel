// bun src/db/cli.ts migrate | rollback | seed | reset
import { migrator, moveMisfiledSeeds, seeder } from "./migrator";
import { sequelize } from "./sequelize";
import { env } from "../config/env";

const command = process.argv[2];

try {
  await moveMisfiledSeeds();
  switch (command) {
    case "migrate":
      await migrator.up();
      break;
    case "rollback":
      await migrator.down();
      break;
    case "seed":
      await seeder.up();
      break;
    case "reset":
      if (env.isProduction) throw new Error("db:reset is disabled in production.");
      await sequelize.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      await migrator.up();
      await seeder.up();
      break;
    default:
      console.error("Usage: bun src/db/cli.ts migrate | rollback | seed | reset");
      process.exitCode = 1;
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
