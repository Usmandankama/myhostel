import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Milestone 1: universities, users, memberships, student profiles, email tokens,
// notifications, announcements and the audit log.
// Enum-like columns are text with CHECK constraints so new values only need a new migration.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    CREATE TABLE universities (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
      name            text NOT NULL,
      logo_url        text,
      primary_colour  text,
      timezone        text NOT NULL DEFAULT 'Asia/Kuala_Lumpur',
      settings        jsonb NOT NULL DEFAULT '{}'::jsonb,
      status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE users (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email                text NOT NULL,
      password_hash        text,
      name                 text NOT NULL,
      phone                text,
      email_verified_at    timestamptz,
      status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
      -- access tokens issued before this time are rejected (set on password reset)
      sessions_revoked_at  timestamptz,
      last_login_at        timestamptz,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX users_email_key ON users (lower(email));

    CREATE TABLE memberships (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      role           text NOT NULL CHECK (role IN ('student', 'property_manager', 'uni_admin', 'platform_admin')),
      -- for property managers: the properties they run (foreign keys arrive with properties in milestone 2)
      property_ids   uuid[] NOT NULL DEFAULT '{}',
      status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
      invited_by_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, university_id)
    );
    CREATE INDEX memberships_university_role_idx ON memberships (university_id, role);

    CREATE TABLE user_tokens (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose     text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password', 'invite')),
      token_hash  text NOT NULL UNIQUE,
      expires_at  timestamptz NOT NULL,
      used_at     timestamptz,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX user_tokens_user_idx ON user_tokens (user_id, purpose);

    CREATE TABLE student_profiles (
      id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id                         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      university_id                   uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      matric_number                   text NOT NULL,
      programme                       text NOT NULL,
      gender                          text NOT NULL CHECK (gender IN ('male', 'female')),
      emergency_contact_name          text NOT NULL,
      emergency_contact_phone         text NOT NULL,
      emergency_contact_relationship  text NOT NULL,
      id_document_key                 text,
      verified_at                     timestamptz,
      verified_by_id                  uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at                      timestamptz NOT NULL DEFAULT now(),
      updated_at                      timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, university_id)
    );
    CREATE UNIQUE INDEX student_profiles_matric_key ON student_profiles (university_id, lower(matric_number));

    CREATE TABLE notifications (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      university_id  uuid REFERENCES universities(id) ON DELETE CASCADE,
      type           text NOT NULL,
      title          text NOT NULL,
      body           text NOT NULL DEFAULT '',
      link           text,
      read_at        timestamptz,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
    CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

    CREATE TABLE announcements (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      -- null: every student of the university; otherwise one property (foreign key added in milestone 2)
      property_id    uuid,
      title          text NOT NULL,
      body           text NOT NULL,
      author_id      uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX announcements_university_idx ON announcements (university_id, created_at DESC);

    CREATE TABLE audit_logs (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid REFERENCES universities(id) ON DELETE CASCADE,
      actor_id       uuid REFERENCES users(id) ON DELETE SET NULL,
      action         text NOT NULL,
      entity_type    text NOT NULL,
      entity_id      uuid,
      changes        jsonb NOT NULL DEFAULT '{}'::jsonb,
      ip             text,
      user_agent     text,
      request_id     text,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_logs_university_idx ON audit_logs (university_id, created_at DESC);
    CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    DROP TABLE IF EXISTS audit_logs, announcements, notifications, student_profiles,
      user_tokens, memberships, users, universities;
  `);
};
