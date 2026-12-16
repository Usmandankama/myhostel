# MyHostel backend

The API for the hostel management system: Elysia on Bun, PostgreSQL through Sequelize.
Only the Next.js server calls it. The frontend imports the `App` type for its Eden Treaty client.

## Run it locally

You need Bun and Docker.

```bash
bun install                 # at the repo root
docker compose up -d        # at the repo root: PostgreSQL on 5432, Mailpit on 1025/8025
cd backend
cp .env.example .env        # then set JWT_SECRET
bun run db:migrate          # create the tables
bun run db:seed             # demo universities and one user per role
bun run dev                 # API on http://localhost:4000
```

- API docs, with every route's request and response: http://localhost:4000/openapi
- Emails the API sends (verification, password reset, invites): http://localhost:8025
- Without Docker, point `DATABASE_URL` at any PostgreSQL 13+ and leave `SMTP_URL` empty to print emails to the console.

## Seeded sign-in accounts

Every password is `password123`.

| Email | University | Role | Notes |
| --- | --- | --- | --- |
| `admin@demo.test` | Universiti Demo | `uni_admin` | |
| `manager@demo.test` | Universiti Demo | `property_manager` | Also `uni_admin` at Kolej Contoh, to try the university switcher |
| `student@demo.test` | Universiti Demo | `student` | Profile filled in, not yet verified |
| `new.student@demo.test` | Universiti Demo | `student` | Email not confirmed: sign-in returns `EMAIL_NOT_VERIFIED` |

University slugs are `demo` and `kolej-contoh`.

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the API and restart on changes |
| `bun run start` | Start the API |
| `bun run db:migrate` / `db:rollback` | Apply, or undo the last, migration |
| `bun run db:seed` | Load the demo data (once) |
| `bun run db:reset` | Drop everything, migrate and seed (not in production) |
| `bun test` | Run the tests against `<database>_test`, rebuilt on every run |
| `bun run typecheck` | Type-check the backend |

## Layout

```
src/
├── index.ts          # starts the server; exports the App type for Eden
├── app.ts            # the Elysia app, error format, /openapi
├── config/env.ts     # environment variables
├── db/               # Sequelize connection, migrations, seeders, CLI
├── models/           # Sequelize models and their associations
├── middleware/       # bearer token, X-University-Id and role checks; request ids
├── lib/              # errors, response helpers, tokens, mail, audit log, rate limit
└── modules/
    └── identity/     # milestone 1: auth, me, students, staff, notifications, announcements, audit log
```

## Conventions

- Routes declare body, query and response schemas, so `/openapi` and the frontend's types stay exact.
- Success is `{ data }`, lists add `page: { page, pageSize, total }`, errors are
  `{ error: { code, message, fields, requestId } }`. Throw the helpers in `src/lib/errors.ts`.
- Protect a route with `signedIn: true` (token only) or `member: "any" | ["uni_admin", ...]` (token, `X-University-Id` and role).
- Record changes with `audit()` from `src/lib/audit.ts`, inside the same transaction.
- Enum columns are `text` with a `CHECK` constraint; add a value with a new migration.
- Money is whole sen in `…Sen` fields; timestamps are UTC ISO strings; dates without a time are `YYYY-MM-DD`.

## What the Next.js server must send

- `Authorization: Bearer <accessToken>` on every `/v1` route, and `X-University-Id` on all but `/v1/me`.
- `X-Forwarded-For` with the browser's IP and the browser's `User-Agent`, so the audit log and contract
  signatures record the person, not the Next.js server.
