// pm2 processes for the shared dev server. Started and reloaded by ./deploy.sh:
//   pm2 startOrReload ecosystem.config.cjs --update-env
//
// Ports default to 4100 (API) and 3100 (frontend) so they don't clash with other projects on the
// server; override with MYHOSTEL_API_PORT and MYHOSTEL_WEB_PORT in the shell that runs deploy.sh.
// The API also reads backend/.env (database, JWT secret, URLs); see DEPLOY.md.

const apiPort = process.env.MYHOSTEL_API_PORT || "4100";
const webPort = process.env.MYHOSTEL_WEB_PORT || "3100";

module.exports = {
  apps: [
    {
      name: "myhostel-api",
      cwd: `${__dirname}/backend`,
      script: "src/index.ts",
      interpreter: process.env.BUN_PATH || "bun",
      env: {
        PORT: apiPort,
        // Development mode keeps uploads on this server's disk, in backend/.storage
        NODE_ENV: "development",
      },
      max_restarts: 10,
      restart_delay: 2000,
    },
    {
      name: "myhostel-web",
      cwd: `${__dirname}/frontend`,
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${webPort}`,
      env: {
        PORT: webPort,
        // The /bff proxy reaches the API here, on this server
        API_URL: `http://127.0.0.1:${apiPort}`,
      },
      max_restarts: 10,
      restart_delay: 2000,
    },
  ],
};
