# Shared dev server

The team's dev server runs the latest `main` in Docker, so everyone sees the same thing at one link:
**https://myhostel.175-145-235-188.sslip.io**

It runs in development mode: the demo data and accounts are there for everyone (password `password123`), and
uploaded files are kept on the server's disk in `backend/.storage` (git ignores it, so deploys never touch it).

| Piece | Where on the server | Port (127.0.0.1 only) |
| --- | --- | --- |
| Website, API, PostgreSQL, Mailpit | `docker compose` in `/root/myhostel` | 3100, 4100, 5442, 1035 / 8035 |
| Caddy (shared with the other projects) | `/etc/caddy/Caddyfile` | 80 / 443 |

The ports are set in `/root/myhostel/.env` and picked to stay clear of the other projects on the server
(3000, 3001, 3005, 3010, 5000, 5432, 8080 and 8110 are theirs).

## Updating the server

After new work is merged into `main`, on the server:

```bash
cd /root/myhostel
./deploy.sh
```

It pulls, rebuilds and restarts the containers, which migrate the database and load any new demo data as they
start. It stops without changing anything if someone has edited files on the server.

## Day to day

Run these in `/root/myhostel`:

- **Status:** `docker compose ps`
- **Logs:** `docker compose logs -f api web` (Ctrl+C stops following, not the app)
- **Restart:** `docker compose restart api web`
- **Stop / start:** `docker compose down` / `docker compose up -d`. Data and uploads are kept.
- **Emails the app sends:** https://myhostel.175-145-235-188.sslip.io/mailpit
- **Demo residences and photos:** loaded on every deploy and every `docker compose up`. Existing ones are skipped;
  a deleted or renamed one is added again. See what it did with `docker compose logs demo`, or run it again with
  `docker compose up demo`.
- **Start over with fresh demo data:** `docker compose down -v && rm -rf backend/.storage && docker compose up -d`.
  This wipes everything for everyone.
- **Back up uploads:** they exist only in `/root/myhostel/backend/.storage`.

The containers restart by themselves after a crash, and after a reboot as long as Docker starts on boot
(`systemctl is-enabled docker` says `enabled`). Stopping Docker on a laptop has no effect here.

## Setting it up again from scratch

On a server with git, Docker (with the compose plugin) and Caddy, as root:

### 1. Code and settings

```bash
cd /root
git clone https://github.com/Usmandankama/myhostel.git
cd myhostel
cat > .env <<'EOF'
WEB_PORT=3100
API_PORT=4100
PG_PORT=5442
MAILPIT_SMTP_PORT=1035
MAILPIT_WEB_PORT=8035
MAILPIT_WEBROOT=/mailpit
PUBLIC_URL=https://myhostel.175-145-235-188.sslip.io
EOF
echo "JWT_SECRET=$(openssl rand -hex 32)" >> .env
```

`PUBLIC_URL` is the site's address: email links and file links point there. After changing it, run
`docker compose up -d --build`.

### 2. Start it

```bash
docker compose up -d --build   # also loads the demo residences and photos
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3100         # should print 200
```

### 3. Caddy

Add the block from [deploy/Caddyfile.example](deploy/Caddyfile.example) to the end of `/etc/caddy/Caddyfile`, then:

```bash
caddy validate --config /etc/caddy/Caddyfile   # the same Caddy serves the other projects: check first
systemctl reload caddy
```

The address uses [sslip.io](https://sslip.io): any name containing the server's IP points at that IP, so no DNS
setup is needed and Caddy gets the HTTPS certificate by itself. For a real domain, point its DNS at the server
and use it in both the Caddy block and `PUBLIC_URL`.

## Before real data goes on it

Anyone with the link can sign in as the demo admin, since the login page lists the demo accounts, and
`/mailpit` shows every email the app sends, including password reset links. Put a password in front of the
site (the `basic_auth` lines in the Caddy example) before anyone uses real student details. Also remove the `demo`
service from `docker-compose.yml`, or the demo residences keep coming back.

## Deploy on push (optional)

[.github/workflows/deploy.yml](.github/workflows/deploy.yml) runs the backend's type check and tests after
every push to `main` and, if they pass, `./deploy.sh` on the server over SSH. It doesn't deploy until these repository secrets are set
(GitHub → Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | The server's address |
| `DEPLOY_USER` | The user that owns the checkout and can run docker (now `root`) |
| `DEPLOY_PORT` | SSH port (leave unset for 22) |
| `DEPLOY_PATH` | `/root/myhostel` |
| `DEPLOY_SSH_KEY` | A private key whose public key is in that user's `~/.ssh/authorized_keys`. Make a new one just for this |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -p <port> <host>`, so the Action knows it's talking to your server |

These secrets give GitHub root access to the server. A separate user that can only run docker in the
checkout is safer.
