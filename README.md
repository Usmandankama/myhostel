# myhostel
Myhostel is a student and property management software

## Repo layout

A Bun workspace. `backend/` is the Elysia API (see [backend/README.md](backend/README.md));
`frontend/` is the Next.js app. When `frontend/package.json` exists, add `"frontend"` to
`workspaces` in the root `package.json` so it can import the backend's `App` type.

```bash
bun install            # installs every workspace
```

## Run everything in Docker

Needs only Docker. From the repo root:

```bash
docker compose up -d --build
```

| What | Where |
| --- | --- |
| Website | http://localhost:3000 (demo accounts are on the login page, password `password123`) |
| API and its docs | http://localhost:4000, docs at http://localhost:4000/openapi |
| Emails the API sends | http://localhost:8025 |
| PostgreSQL | `localhost:5442`, user, password and database all `myhostel` |

The API migrates the database and loads the demo data each time it starts (skipping what's already done).
Uploaded files are kept in `backend/.storage`. After pulling new code, run the same command again to rebuild.

- **Logs:** `docker compose logs -f api web`
- **Stop:** `docker compose down`. The database and uploads are kept.
- **Start over with fresh demo data:** `docker compose down -v`, delete `backend/.storage`, then start again.
- **A port is taken:** set `WEB_PORT`, `API_PORT`, `PG_PORT`, `MAILPIT_SMTP_PORT` or `MAILPIT_WEB_PORT` in a `.env`
  file next to `docker-compose.yml`.

To work on the code with live reload instead, start only the database and inbox
(`docker compose up -d postgres mailpit`) and run the API and frontend with Bun; see
[backend/README.md](backend/README.md).

## Shared dev server

The team's dev server runs the latest `main` in Docker at https://myhostel.175-145-235-188.sslip.io, with
uploads kept on its disk. Updating it, day-to-day commands and setup are in [DEPLOY.md](DEPLOY.md).
