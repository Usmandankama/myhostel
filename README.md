# myhostel
Myhostel is a student and property management software

## Repo layout

A Bun workspace. `backend/` is the Elysia API (see [backend/README.md](backend/README.md));
`frontend/` is the Next.js app. When `frontend/package.json` exists, add `"frontend"` to
`workspaces` in the root `package.json` so it can import the backend's `App` type.

```bash
bun install            # installs every workspace
docker compose up -d   # PostgreSQL and Mailpit for local development
```
