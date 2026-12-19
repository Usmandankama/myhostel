# The API. Built from the repo root: docker compose build api
FROM oven/bun:1.3.5

WORKDIR /app
# The backend is a workspace of the root package.json, so the lockfile lives at the root
COPY package.json bun.lock ./
COPY backend/package.json backend/
RUN bun install --frozen-lockfile --production

COPY backend backend
WORKDIR /app/backend

ENV NODE_ENV=development PORT=4000
EXPOSE 4000
# Migrate and load any demo data not loaded yet, then start. Both steps skip what's already done.
CMD ["sh", "-c", "bun run db:migrate && bun run db:seed && exec bun src/index.ts"]
