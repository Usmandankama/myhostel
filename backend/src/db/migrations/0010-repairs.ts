import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Repair requests: something broken in a student's room, and what the housing office did about it.
// A request belongs to the booking of the student who reported it, which says the room and property.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    CREATE TABLE repairs (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      booking_id     uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      title          text NOT NULL,
      description    text NOT NULL DEFAULT '',
      category       text NOT NULL CHECK (category IN ('electrical', 'plumbing', 'furniture', 'appliance', 'door_or_window', 'internet', 'pests', 'other')),
      priority       text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'urgent')),
      status         text NOT NULL DEFAULT 'reported' CHECK (status IN ('reported', 'in_progress', 'resolved', 'cancelled')),
      -- when it was resolved or cancelled
      closed_at      timestamptz,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      CHECK ((closed_at IS NULL) = (status IN ('reported', 'in_progress')))
    );
    CREATE INDEX repairs_university_status_idx ON repairs (university_id, status, created_at);
    CREATE INDEX repairs_booking_idx ON repairs (booking_id);

    CREATE TABLE repair_updates (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      repair_id      uuid NOT NULL REFERENCES repairs(id) ON DELETE CASCADE,
      author_id      uuid REFERENCES users(id) ON DELETE SET NULL,
      -- who the student sees it's from, such as "Technician"
      posted_as      text NOT NULL,
      note           text NOT NULL DEFAULT '',
      -- set when this update changed the status
      status         text CHECK (status IN ('reported', 'in_progress', 'resolved', 'cancelled')),
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      CHECK (note <> '' OR status IS NOT NULL)
    );
    CREATE INDEX repair_updates_repair_idx ON repair_updates (repair_id, created_at);
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`DROP TABLE IF EXISTS repair_updates, repairs;`);
};
