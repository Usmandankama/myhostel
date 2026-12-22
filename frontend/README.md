# Myhostel test frontend (local only, not committed)

A Next.js 16 app for clicking through the backend. Styled after the "Student housing site design" canvas.
Git ignores this folder through `.git/info/exclude` (your machine only), so nothing here gets committed.

## Run

One command starts what's missing (Postgres on 5433, the API on :4000) and this app on :3000, in one terminal:

```powershell
cd frontend
bun run dev:all
```

- Output is tagged `[api]` and `[web]`. Ctrl+C stops the API and frontend it started; Postgres keeps running.
- An API already running on :4000 (say, `bun run dev` in another terminal) is reused and left alone.
- If port 3000, or 4000 without our API, is taken, it says which process has it and stops.
- It runs `db:migrate` before starting the API. Seed data stays as `bun run db:seed` (or `db:reset`) by hand.
- Postgres paths: `PG_BIN` (default `C:\msys64\ucrt64\bin`), `PGDATA` (default `%USERPROFILE%\.myhostel\pgdata`), `PGPORT` (5433).

To run them separately: `bun run dev` in `backend/` and in `frontend/`.

Seeded logins are on the login page (password `password123`).

## Demo data for a testing session

```powershell
cd frontend
bun run seed:demo
```

Docker does this by itself on every `docker compose up` (the `demo` service); run it by hand only without Docker.

Needs the API running and `bun run db:seed` done. Through the API, as `admin@demo.test`, it adds to Universiti Demo:

| Residence | Type | Where | Blocks | Rooms |
| --- | --- | --- | --- | --- |
| Kolej Kenanga | owned, run by Mei Ling | on campus, Skudai | Block A (female), Block B (male) | 28 |
| Residensi Taman Universiti | leased, head lease to 2029 | Taman Universiti | Wing A (female), Wing B (male) | 22 (3 with a price override) |
| Kolej Seroja (Postgraduate) | owned | on campus, by the library | Seroja Court (mixed) | 13 |
| Mutiara Heights Student Suites | leased, head lease to 2028 | Mount Austin, Johor Bahru | Tower Delima, Tower Nilam (both female) | 21 |

Plus room types Single standard, Studio and Twin en-suite, photos for every room type and residence (also the two from
`db:seed`), map coordinates, and one announcement per residence. About 1 in 7 rooms is occupied and 1 in 11 under
maintenance. Running it again changes nothing; `bun run db:reset` in `backend/` then `seed:demo` starts over.

Photos are from Wikimedia Commons, credited in `demo-assets/CREDITS.md`. Maps are OpenStreetMap through Leaflet (no key).

## How it talks to the API

- `lib/api.ts` is an Eden Treaty client typed with the backend's `App` type (`../backend/src/index.ts`).
  `tsconfig.json` maps `elysia` to `../backend/node_modules/elysia` so both sides share one copy of its types.
- Calls go to `/bff/*` (`app/bff/[...path]/route.ts`), which forwards to `API_URL` and adds
  `Authorization` (httpOnly `mh_token` cookie, set on a successful `/auth/login`), `X-University-Id`
  (`mh_uni` cookie, set by the university switcher), `X-Forwarded-For` and the browser's `User-Agent`.
- Uploads: `POST /v1/uploads`, then the browser PUTs the file to the signed URL (`lib/upload.ts`).

## Pages

| Path | API |
| --- | --- |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` (also `?invite=1`) | `/auth/*` |
| `/`, `/search`, `/residences/[id]` | properties, room types |
| `/apply` | `GET/PUT /v1/me/student-profile`, `PATCH /v1/me`, ID upload (preferences are UI only: no applications API yet) |
| `/my-stay` | offers, bookings, invoices, repair requests, notifications, announcements, `/v1/university`, `PATCH /v1/me` |
| `/pay/[id]` | an invoice, and `POST /v1/invoices/:id/test-payment`: a pretend checkout, no real money |
| `/staff/bookings`, `/staff/invoices` | check-in and check-out, cancelling; invoices, office payments, due dates |
| `/staff/repairs` | repair requests: filters, updates for the student, status and priority |
| `/staff/students` | list, detail, verify |
| `/staff/members` | list, invite, edit role/properties/status, resend invite |
| `/staff/properties`, `/staff/properties/[id]` | properties CRUD, blocks, head leases (+ document), media |
| `/staff/room-types`, `/staff/rooms` | CRUD, media, filters, price overrides |
| `/staff/announcements`, `/staff/audit` | post/edit/delete; audit log with filters |

Every API error shows its message, field errors, code and request id.
