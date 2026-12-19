import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Milestone 3: application windows, applications, offers and bookings.
//
// A student applies in a window and ranks the property and room type they want. The housing
// office approves the application and offers one room; accepting the offer creates a booking
// for the window's tenancy dates. A room holds as many students as its room type's capacity:
// live bookings and unexpired pending offers each hold one bed.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    CREATE TABLE application_windows (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id        uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      name                 text NOT NULL,
      opens_at             timestamptz NOT NULL,
      closes_at            timestamptz NOT NULL,
      tenancy_start        date NOT NULL,
      tenancy_end          date NOT NULL,
      offer_expiry_hours   integer NOT NULL DEFAULT 72 CHECK (offer_expiry_hours BETWEEN 1 AND 720),
      deposit_sen          integer NOT NULL DEFAULT 0 CHECK (deposit_sen >= 0),
      reservation_fee_sen  integer NOT NULL DEFAULT 0 CHECK (reservation_fee_sen >= 0),
      status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      CHECK (closes_at > opens_at),
      CHECK (tenancy_end > tenancy_start)
    );
    CREATE UNIQUE INDEX application_windows_name_key ON application_windows (university_id, lower(name));

    CREATE TABLE applications (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      window_id      uuid NOT NULL REFERENCES application_windows(id) ON DELETE CASCADE,
      student_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status         text NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'withdrawn')),
      -- ranked list of { propertyId, roomTypeId }, first choice first
      preferences    jsonb NOT NULL DEFAULT '[]',
      submitted_at   timestamptz,
      reviewer_id    uuid REFERENCES users(id) ON DELETE SET NULL,
      review_note    text,
      reviewed_at    timestamptz,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    -- one application per student per window; a withdrawn one is reopened instead of duplicated
    CREATE UNIQUE INDEX applications_window_student_key ON applications (window_id, student_id);
    CREATE INDEX applications_queue_idx ON applications (university_id, window_id, status, submitted_at);

    CREATE TABLE offers (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id   uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      application_id  uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      room_id         uuid NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
      expires_at      timestamptz NOT NULL,
      status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
      responded_at    timestamptz,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX offers_application_idx ON offers (application_id);
    CREATE INDEX offers_room_pending_idx ON offers (room_id) WHERE status = 'pending';
    -- at most one pending offer per application
    CREATE UNIQUE INDEX offers_one_pending_key ON offers (application_id) WHERE status = 'pending';

    CREATE TABLE bookings (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      offer_id       uuid NOT NULL UNIQUE REFERENCES offers(id) ON DELETE RESTRICT,
      student_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      room_id        uuid NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
      start_date     date NOT NULL,
      end_date       date NOT NULL,
      status         text NOT NULL DEFAULT 'pending_payment'
                       CHECK (status IN ('pending_payment', 'confirmed', 'checked_in', 'checked_out', 'cancelled')),
      confirmed_at   timestamptz,
      checked_in_at  timestamptz,
      checked_out_at timestamptz,
      cancelled_at   timestamptz,
      cancel_reason  text,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      CHECK (end_date > start_date)
    );
    CREATE INDEX bookings_room_idx ON bookings (room_id, start_date) WHERE status IN ('pending_payment', 'confirmed', 'checked_in');
    CREATE INDEX bookings_student_idx ON bookings (student_id, start_date);
    CREATE INDEX bookings_university_status_idx ON bookings (university_id, status);
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`DROP TABLE IF EXISTS bookings, offers, applications, application_windows;`);
};
