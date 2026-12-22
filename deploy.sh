#!/usr/bin/env bash
# Updates the shared dev server to the latest commit of its branch and rebuilds the containers.
# Run it on the server from the repo folder (the GitHub Action does the same over SSH):
#
#   ./deploy.sh
#
# The database (a Docker volume) and uploads (backend/.storage, ignored by git) survive every deploy.
set -euo pipefail
cd "$(dirname "$0")"

branch="$(git rev-parse --abbrev-ref HEAD)"
echo "==> Pulling $branch"
# --ff-only: if someone changed files on the server, stop rather than overwrite them
git pull --ff-only origin "$branch"

echo "==> Rebuilding and restarting"
# The API migrates the database and loads any new demo data when it starts
docker compose up -d --build

echo "==> Clearing this project's old images"
# Only images built for myhostel: the server runs other projects too
docker image prune -f --filter label=com.docker.compose.project=myhostel >/dev/null

docker compose ps
echo "==> Deployed $(git log -1 --format='%h %s')"
