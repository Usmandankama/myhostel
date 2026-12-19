#!/usr/bin/env bash
# Updates the shared dev server to the latest commit of its branch and restarts the apps.
# Run it on the server from the repo folder (the GitHub Action does the same over SSH):
#
#   ./deploy.sh
#
# Uploaded files live in backend/.storage, which git ignores, so they survive every deploy.
set -euo pipefail
cd "$(dirname "$0")"

branch="$(git rev-parse --abbrev-ref HEAD)"
echo "==> Pulling $branch"
# --ff-only: if someone changed files on the server, stop rather than overwrite them
git pull --ff-only origin "$branch"

echo "==> Installing packages"
bun install
(cd frontend && bun install)

echo "==> Migrating and loading any new demo data"
(cd backend && bun run db:migrate && bun run db:seed)

echo "==> Building the frontend"
# Baked into the home page's footer link; set it in the shell or in ~/.profile on the server
(cd frontend && NEXT_PUBLIC_API_DOCS_URL="${NEXT_PUBLIC_API_DOCS_URL:-/openapi}" bun run build)

echo "==> Restarting"
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save

echo "==> Deployed $(git log -1 --format='%h %s')"
