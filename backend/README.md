# MyHostel backend

The API for the hostel management system: Elysia on Bun, PostgreSQL through Sequelize.
Only the Next.js server calls it. The frontend imports the `App` type for its Eden Treaty client.

## Run it locally

To run the whole app without installing anything but Docker, see "Run everything in Docker" in the
[root README](../README.md). To work on the API with live reload, you need Bun and Docker:

```bash
bun install                 # at the repo root
docker compose up -d postgres mailpit   # at the repo root: PostgreSQL on 5442, Mailpit on 1025/8025
docker compose --profile s3 up -d minio minio-setup   # MinIO on 9000/9001, or set S3_BUCKET= in .env
cd backend
cp .env.example .env        # then set JWT_SECRET
bun run db:migrate          # create the tables
bun run db:seed             # demo universities and one user per role
bun run dev                 # API on http://localhost:4000
```

- API docs, with every route's request and response: http://localhost:4000/openapi
- Emails the API sends (verification, password reset, invites): http://localhost:8025
- Uploaded files: the MinIO console at http://localhost:9001 (`myhostel` / `myhostel-secret`)
- Without Docker, point `DATABASE_URL` at any PostgreSQL 13+, leave `SMTP_URL` empty to print emails to the console,
  and leave `S3_BUCKET` empty to keep uploads in `STORAGE_DIR` (served by the API at `/storage/*`; not allowed in production).

## Seeded sign-in accounts

Every password is `password123`.

| Email | University | Role | Notes |
| --- | --- | --- | --- |
| `admin@demo.test` | Universiti Demo | `uni_admin` | |
| `manager@demo.test` | Universiti Demo | `property_manager` | Also `uni_admin` at Kolej Contoh, to try the university switcher |
| `student@demo.test` | Universiti Demo | `student` | Profile filled in, not yet verified |
| `new.student@demo.test` | Universiti Demo | `student` | Email not confirmed: sign-in returns `EMAIL_NOT_VERIFIED` |

University slugs are `demo` and `kolej-contoh`.

Universiti Demo also has three properties: Kolej Kediaman Cempaka (owned, run by `manager@demo.test`, a female and
a male block), Residensi Taman Ilmu (leased, with a head lease to 2028-12-31) and Kolej Lama (inactive, hidden from
students), with three room types and 22 rooms.

It has two application windows: Semester 2 2026/27, open for 30 days from when you seed (tenancy 2027-03-01 to
2027-07-31), and Semester 1 2027/28, a draft. `student@demo.test` has a submitted application in the open one.
Verify the student (`POST /v1/students/:id/verify`) before approving it.

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the API and restart on changes |
| `bun run start` | Start the API |
| `bun run db:migrate` / `db:rollback` | Apply, or undo the last, migration |
| `bun run db:seed` | Load demo data not loaded yet (run it after pulling a new milestone) |
| `bun run db:reset` | Drop everything, migrate and seed (not in production) |
| `bun test` | Run the tests against `<database>_test`, rebuilt on every run |
| `bun run typecheck` | Type-check the backend |

## Layout

```
src/
├── index.ts          # starts the server and the jobs; exports the App type for Eden
├── app.ts            # the Elysia app, error format, /openapi
├── jobs.ts           # work that runs by itself every ten minutes: rent invoices, reminders and cancellations
├── config/env.ts     # environment variables
├── db/               # Sequelize connection, migrations, seeders, CLI
├── models/           # Sequelize models and their associations
├── middleware/       # bearer token, X-University-Id and role checks; request ids
├── lib/              # errors, response helpers, tokens, mail, audit log, rate limit, file storage and uploads
└── modules/
    ├── identity/     # milestone 1: auth, me, students, staff, notifications, announcements, audit log
    ├── properties/   # milestone 2: properties, blocks, room types, rooms, head leases, media
    ├── bookings/     # milestone 3: application windows, applications, offers, bookings; rules.ts says who gets which room
    ├── payments/     # milestone 4: invoices, office payments and rent (rent.ts); service.ts makes every change to money
    ├── repairs/      # repair requests from students, and the staff updates on them
    └── files/        # POST /v1/uploads, and /storage/* when files are kept on disk
```

## Conventions

- Routes declare body, query and response schemas, so `/openapi` and the frontend's types stay exact.
- Success is `{ data }`, lists add `page: { page, pageSize, total }`, errors are
  `{ error: { code, message, fields, requestId } }`. Throw the helpers in `src/lib/errors.ts`.
- Protect a route with `signedIn: true` (token only) or `member: "any" | ["uni_admin", ...]` (token, `X-University-Id` and role).
- Record changes with `audit()` from `src/lib/audit.ts`, inside the same transaction.
- Enum columns are `text` with a `CHECK` constraint; add a value with a new migration.
- Money is whole sen in `…Sen` fields; timestamps are UTC ISO strings; dates without a time are `YYYY-MM-DD`.
- Files: `POST /v1/uploads` issues a key and a signed URL; the browser `PUT`s the file there. A request that refers to
  a file sends the key, checked with `claimUpload()` from `src/lib/uploads.ts`; responses return short-lived `…Url` links
  made with `fileUrl()` from `src/lib/storage.ts`, never the bucket address.
- 360° tours: a `panorama` is an image twice as wide as it is high. `PUT /v1/media/:id/links` sets the arrows from one
  to others of the same property, room type or room; public and signed-in property pages return them, with the panoramas
  of each room type on offer. The website draws them with WebGL, so an S3 bucket's CORS rules must allow `GET` (as well
  as `PUT`) from `WEB_URL`.
- Properties, blocks, room types and rooms are never deleted: give them a status instead.
- A rule that blocks an action returns 409 with a code naming it, such as `ROOM_UNAVAILABLE` or `GENDER_MISMATCH`.
  Each route's `/openapi` description lists the codes it can return.

## How a student gets a room

1. An admin creates an application window (a draft) and opens it. Students apply between `opensAt` and `closesAt`.
2. A student drafts an application, ranks up to five property and room type choices, and submits it. One application
   per window; withdrawing and applying again reopens the same one.
3. Closing the window moves submitted applications to `under_review`. Admins approve (the student's enrolment must be
   verified) or reject with a note, before or after closing.
4. An admin offers one room to an approved application. `GET /v1/applications/:id/rooms` lists the rooms that can be
   offered. The offer holds a bed for `offerExpiryHours`.
5. The student accepts, creating a booking in `pending_payment` for the window's tenancy dates, or declines, and the
   admin can offer another room.
   Accepting also creates an invoice for the window's deposit and reservation fee, as they are at that moment. If both
   are zero there's no invoice, and the booking is `confirmed` at once.
6. The student pays at the office and an admin records it with `POST /v1/invoices/:id/payments`, in one or more parts.
   Paying in full makes the booking `confirmed`. Managers check the student in and out.

The invoice is due `paymentDueDays` after accepting (7 unless the window says otherwise), and an admin can move the date
with `PATCH /v1/invoices/:id`. The student is reminded by notification and email two days before. If nothing has been
paid by the end of the due date, the booking is cancelled and the bed is free again. A part-paid booking is never
cancelled automatically: `GET /v1/invoices?overdue=true` lists it for the office. `src/jobs.ts` runs this inside the API,
when it starts and every ten minutes.

There's no payment gateway yet. Outside production, `POST /v1/invoices/:id/test-payment` lets a student pretend to pay
online: it always succeeds, pays everything left with method `test`, and no money moves. In production it returns 409
`ONLINE_PAYMENT_OFF`.

Payments are never edited or deleted. `POST /v1/payments/:id/void` takes back a mistaken or bounced one, which puts a
`confirmed` booking back to `pending_payment` with at least three days to pay. Cancelling a booking voids its invoices; their `paidSen` is then the money
to refund, which the office does outside the app for now.

## Rent

- A booking keeps the room's price from when the student accepted (`rentSen`, `rentPeriod`), so later price changes don't touch it.
- Once a booking is `confirmed`, each month of its tenancy gets an invoice (`kind: rent`) seven days before the month starts,
  due on its first day. A part month is charged by the day. Rooms priced by semester or session get one invoice for the
  whole price, due when the tenancy starts. Nobody gets less than seven days to pay.
- The student is reminded two days before the due date, and told once when it's late. Late rent never cancels a booking
  or adds a fee; `GET /v1/invoices?kind=rent&overdue=true` lists it.
- Checking out stops rent and voids invoices for months that haven't started. Months already started stay owed.
- `src/jobs.ts` runs `modules/payments/rent.ts` and catches up on anything missed while the API was down. Bookings from
  before rent existed are billed from the month after the migration ran, never for the past.

## Repairs

- A student who is checked in reports a problem with `POST /v1/repairs`. It belongs to their booking, which says the room.
  The property's managers are notified, or the university's admins if it has none.
- Staff answer with `POST /v1/repairs/:id/updates`: a note, a status (`in_progress` or `resolved`), a priority, or any of
  them together. `postedAs` is who the student sees it's from, such as "Technician". The student is notified of notes and
  status changes, but not of a priority change alone.
- A request is `reported`, `in_progress`, `resolved` or `cancelled`. Staff can reopen a resolved one; only the student can
  cancel, while it's still open. Updates are never edited or deleted.
- Notifications are in the app only; no email is sent.

## Who fits in a room

A room holds as many students as its room type's capacity. Live bookings (`pending_payment`, `confirmed`,
`checked_in`) and pending offers that haven't expired each take a bed when their dates overlap. A room can't be
offered when it's in maintenance or blocked, its property is inactive, its block is for the other gender, or it's in
a leased property whose head lease doesn't cover the whole tenancy. Checking in turns an `available` room `occupied`;
the last check-out turns it back.

## What the Next.js server must send

- `Authorization: Bearer <accessToken>` on every `/v1` route, and `X-University-Id` on all but `/v1/me`.
- `X-Forwarded-For` with the browser's IP and the browser's `User-Agent`, so the audit log and contract
  signatures record the person, not the Next.js server.
