# The website. Built from the repo root: docker compose build web
# It needs the backend's source and packages too, because it type-checks against the API's types.
FROM node:22-bookworm-slim
COPY --from=oven/bun:1.3.5 /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app
COPY package.json bun.lock ./
COPY backend/package.json backend/
RUN bun install --frozen-lockfile
COPY frontend/package.json frontend/bun.lock frontend/
RUN cd frontend && bun install --frozen-lockfile

COPY backend backend
COPY frontend frontend
WORKDIR /app/frontend

# Baked into the page at build time: the footer's API docs link, and the site's address for social previews
ARG NEXT_PUBLIC_API_DOCS_URL=http://localhost:4000/openapi
ARG SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_API_DOCS_URL=$NEXT_PUBLIC_API_DOCS_URL SITE_URL=$SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN node node_modules/next/dist/bin/next build

ENV PORT=3000
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]
