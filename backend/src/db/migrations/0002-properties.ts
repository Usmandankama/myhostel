import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Milestone 2: properties, blocks, room types, rooms, head leases, media and uploads.
// Properties, blocks, room types and rooms are never deleted: set a status instead, so later
// bookings and invoices keep pointing at something real.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    CREATE TABLE properties (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id   uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      -- the staff member in charge, shown to students; access still comes from memberships.property_ids
      manager_id      uuid REFERENCES users(id) ON DELETE SET NULL,
      name            text NOT NULL,
      campus          text,
      address         text NOT NULL,
      lat             numeric(9, 6) CHECK (lat BETWEEN -90 AND 90),
      lng             numeric(9, 6) CHECK (lng BETWEEN -180 AND 180),
      ownership_type  text NOT NULL CHECK (ownership_type IN ('owned', 'leased')),
      amenities       text[] NOT NULL DEFAULT '{}',
      description     text NOT NULL DEFAULT '',
      status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX properties_name_key ON properties (university_id, lower(name));

    CREATE TABLE blocks (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id       uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      property_id         uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      name                text NOT NULL,
      gender_restriction  text NOT NULL DEFAULT 'mixed' CHECK (gender_restriction IN ('male', 'female', 'mixed')),
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX blocks_name_key ON blocks (property_id, lower(name));

    CREATE TABLE room_types (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id   uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      name            text NOT NULL,
      capacity        integer NOT NULL CHECK (capacity > 0),
      base_price_sen  integer NOT NULL CHECK (base_price_sen >= 0),
      billing_period  text NOT NULL CHECK (billing_period IN ('month', 'semester', 'session')),
      amenities       text[] NOT NULL DEFAULT '{}',
      description     text NOT NULL DEFAULT '',
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX room_types_name_key ON room_types (university_id, lower(name));

    CREATE TABLE rooms (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id       uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      block_id            uuid NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
      room_type_id        uuid NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
      number              text NOT NULL,
      floor               integer NOT NULL DEFAULT 0,
      status              text NOT NULL DEFAULT 'available'
                            CHECK (status IN ('available', 'occupied', 'maintenance', 'blocked')),
      -- null: charge the room type's base price
      price_override_sen  integer CHECK (price_override_sen >= 0),
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX rooms_number_key ON rooms (block_id, lower(number));
    CREATE INDEX rooms_university_status_idx ON rooms (university_id, status);
    CREATE INDEX rooms_room_type_idx ON rooms (room_type_id);

    CREATE TABLE head_leases (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id     uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      property_id       uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      landlord_name     text NOT NULL,
      landlord_contact  text NOT NULL DEFAULT '',
      start_date        date NOT NULL,
      -- no booking may end after this (checked from milestone 3)
      end_date          date NOT NULL,
      monthly_rent_sen  integer NOT NULL CHECK (monthly_rent_sen >= 0),
      document_key      text,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CHECK (end_date > start_date)
    );
    CREATE INDEX head_leases_property_idx ON head_leases (property_id, start_date);

    -- Files the API handed out an upload URL for. Attaching a key checks it was issued
    -- in the same university, for the same purpose (and, for ID documents, to the same person).
    CREATE TABLE uploads (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      user_id        uuid REFERENCES users(id) ON DELETE SET NULL,
      key            text NOT NULL UNIQUE,
      purpose        text NOT NULL CHECK (purpose IN ('id_document', 'media', 'lease_document')),
      file_name      text NOT NULL,
      content_type   text NOT NULL,
      size_bytes     bigint NOT NULL CHECK (size_bytes > 0),
      created_at     timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE media (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      owner_type     text NOT NULL CHECK (owner_type IN ('property', 'room_type', 'room')),
      -- the property, room type or room; checked by the API since it can point at three tables
      owner_id       uuid NOT NULL,
      kind           text NOT NULL CHECK (kind IN ('photo', 'video', 'panorama')),
      storage_key    text NOT NULL,
      caption        text NOT NULL DEFAULT '',
      sort_order     integer NOT NULL DEFAULT 0,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX media_owner_idx ON media (owner_type, owner_id, sort_order);

    -- Announcements for one property now point at a real one
    ALTER TABLE announcements
      ADD CONSTRAINT announcements_property_id_fkey
      FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE;
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE announcements DROP CONSTRAINT IF EXISTS announcements_property_id_fkey;
    DROP TABLE IF EXISTS media, uploads, head_leases, rooms, room_types, blocks, properties;
  `);
};
