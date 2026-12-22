import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// 360° tours: panoramas of one property or room type, joined by arrows visitors click to walk between them.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    -- A smaller copy of a large panorama, for phones; null when the file is small enough already
    ALTER TABLE media ADD COLUMN small_storage_key text;

    CREATE TABLE media_links (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      from_media_id  uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      to_media_id    uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      -- Where the arrow sits in the panorama, in degrees from its centre: right and up are positive
      yaw            double precision NOT NULL CHECK (yaw BETWEEN -180 AND 180),
      pitch          double precision NOT NULL CHECK (pitch BETWEEN -90 AND 90),
      created_at     timestamptz NOT NULL DEFAULT now(),
      CHECK (from_media_id <> to_media_id),
      UNIQUE (from_media_id, to_media_id)
    );
    CREATE INDEX media_links_to_idx ON media_links (to_media_id);
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    DROP TABLE IF EXISTS media_links;
    ALTER TABLE media DROP COLUMN IF EXISTS small_storage_key;
  `);
};
