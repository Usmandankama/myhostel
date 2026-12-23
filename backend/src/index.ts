// Entry point. Starts the API, and exports the App type for the frontend's Eden Treaty client:
//   import type { App } from "backend";
import { app } from "./app";
import { env } from "./config/env";
import { sequelize } from "./db/sequelize";
import { startJobs } from "./jobs";

export type { App } from "./app";

if (import.meta.main) {
  await sequelize.authenticate();
  app.listen(env.port);
  console.info(`API on http://localhost:${env.port} · docs at http://localhost:${env.port}/openapi`);

  const stopJobs = startJobs();

  const shutdown = async () => {
    await app.stop();
    await stopJobs();
    await sequelize.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
