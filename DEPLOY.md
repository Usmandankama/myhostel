# Shared dev server

One server runs the latest commit of one branch, so the whole team sees the same thing at one URL.
Pushing to that branch deploys it (see [Deploy on push](#deploy-on-push)), or run `./deploy.sh` on the server.

It runs in development mode: the demo data and accounts are there for everyone, and uploaded files are
kept on the server's disk in `backend/.storage` (git ignores it, so deploys never touch it).

| Piece | Where | Port |
| --- | --- | --- |
| Frontend (Next.js, pm2 `myhostel-web`) | `frontend/` | 3100 |
| API (Elysia on Bun, pm2 `myhostel-api`) | `backend/` | 4100 |
| PostgreSQL and Mailpit | `docker compose`, or a Postgres already on the server | your choice |
| Caddy (already on the server) | one domain in front of all of it, with HTTPS | 80 / 443 |

The ports are picked to stay clear of other projects. Change them with `MYHOSTEL_API_PORT` and
`MYHOSTEL_WEB_PORT` (see `ecosystem.config.cjs`), and in the Caddy site to match. On our server (checked
2026-12-19) 3000, 3001, 3005, 3010, 5000, 5432, 8080 and 8110 belong to other projects; 3100, 4100, 5442,
1035 and 8035 were free.

## Or run it all in Docker

Instead of pm2, the server can run the same containers as a laptop (see "Run everything in Docker" in the
[README](README.md)). Put a `.env` next to `docker-compose.yml` with ports free on the server and the site's address:

```bash
WEB_PORT=3100
API_PORT=4100
PUBLIC_URL=https://hostel.example.com
# Generate with: openssl rand -hex 32
JWT_SECRET=...
MAILPIT_WEBROOT=/mailpit
MAILPIT_SMTP_PORT=1035
MAILPIT_WEB_PORT=8035
```

Then `docker compose up -d --build`, and again after every `git pull`. The Caddy site in
[deploy/Caddyfile.example](deploy/Caddyfile.example) works unchanged with these ports. Uploads are kept in
`backend/.storage` in the checkout.

## First-time setup

Needs git, [Bun](https://bun.sh), Node.js 20+, pm2 and Caddy on the server.

### 1. Get the code

```bash
git clone https://github.com/Usmandankama/myhostel.git
cd myhostel
git checkout usman          # the branch the server follows
```

### 2. A database (and Mailpit, to read the emails the API sends)

Either use the compose file, on ports nobody else uses. Create `.env` next to `docker-compose.yml`:

```bash
PG_PORT=5442
MAILPIT_SMTP_PORT=1035
MAILPIT_WEB_PORT=8035
MAILPIT_WEBROOT=/mailpit
```

```bash
docker compose up -d postgres mailpit
```

Or create a database in a PostgreSQL 13+ the server already runs:

```sql
CREATE USER myhostel WITH PASSWORD 'choose-one';
CREATE DATABASE myhostel OWNER myhostel;
```

If you skip Mailpit, leave `SMTP_URL` empty below: emails are then printed in `pm2 logs myhostel-api`.
The Caddy site expects Mailpit's web port at 8035; change the `/mailpit*` block if yours differs.
A PostgreSQL already listens on 5432 on our server, so either option works; the compose one stays on 5442.

### 3. `backend/.env`

```bash
cp backend/.env.example backend/.env
```

Then set:

```bash
NODE_ENV=development
DATABASE_URL=postgres://myhostel:myhostel@127.0.0.1:5442/myhostel
# Generate with: bun -e "console.log(crypto.randomUUID()+crypto.randomUUID())"
JWT_SECRET=...
# The site's public address: email links and file links point here
WEB_URL=https://hostel.example.com
PUBLIC_API_URL=https://hostel.example.com
SMTP_URL=smtp://127.0.0.1:1035
# Empty: keep uploads on this server, in backend/.storage
S3_BUCKET=
```

`PORT` is set by pm2, so the one in this file is ignored.

### 4. First deploy

```bash
./deploy.sh
```

It installs packages, migrates, loads the demo data, builds the frontend and starts both apps in pm2.
Check them with `pm2 status`. If pm2 doesn't already start on boot here, run `pm2 startup` once.

Optional: the demo photos and extra residences the frontend team uses:

```bash
cd frontend && API_URL=http://127.0.0.1:4100 bun seed-demo.ts
```

### 5. Caddy

Add the site block from [deploy/Caddyfile.example](deploy/Caddyfile.example) to `/etc/caddy/Caddyfile`, with
the domain and a password hash for the team, then reload Caddy; the steps are at the top of that file. Caddy
gets the HTTPS certificate itself once the domain's DNS points at the server. The site is behind a shared
password because the login page lists the demo accounts and their password.

Run `caddy validate` before reloading: the same Caddy serves the other projects, and a broken Caddyfile would
stop the reload for all of them (the running sites stay up).

## Deploy on push

[.github/workflows/deploy.yml](.github/workflows/deploy.yml) runs `./deploy.sh` on the server over SSH after
every push to `usman`. It does nothing until these repository secrets are set
(GitHub → Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | The server's address |
| `DEPLOY_USER` | The user that owns the checkout and runs pm2 |
| `DEPLOY_PORT` | SSH port (leave unset for 22) |
| `DEPLOY_PATH` | Full path of the checkout, e.g. `/home/deploy/myhostel` |
| `DEPLOY_SSH_KEY` | A private key whose public key is in that user's `~/.ssh/authorized_keys`. Make a new one just for this |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -p <port> <host>`, so the Action knows it's talking to your server |

## Day to day

- **See logs:** `pm2 logs myhostel-api` or `pm2 logs myhostel-web`
- **Restart:** `pm2 restart myhostel-api myhostel-web`
- **Start the demo data again:** `cd backend && bun run db:reset`. This wipes the database for everyone. Uploaded
  files stay in `backend/.storage`; delete that folder too for a clean slate.
- **Back up uploads:** they exist only in `backend/.storage` on this server.
- **Don't edit files on the server.** A deploy stops if the checkout has local changes, rather than overwrite them.
