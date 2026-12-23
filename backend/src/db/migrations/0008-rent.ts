import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Rent. A booking keeps the room's price from the day the offer was accepted, and an invoice is made
// for each month of the tenancy, or one for all of it when the room is priced by semester or session
// (modules/payments/rent.ts).

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE bookings
      ADD COLUMN rent_sen     integer CHECK (rent_sen >= 0),
      ADD COLUMN rent_period  text CHECK (rent_period IN ('month', 'semester', 'session')),
      -- the first day not billed for yet; null when there's nothing more to bill
      ADD COLUMN next_rent_on date;

    UPDATE bookings b SET rent_sen = COALESCE(r.price_override_sen, rt.base_price_sen), rent_period = rt.billing_period
      FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = b.room_id;
    ALTER TABLE bookings ALTER COLUMN rent_sen SET NOT NULL, ALTER COLUMN rent_period SET NOT NULL;

    -- Tenancies that haven't started are billed in full. Those under way are billed from next month, never
    -- for the past: rent up to now was collected outside the app.
    UPDATE bookings b SET next_rent_on = n.next_on
      FROM (
        SELECT b2.id,
               CASE WHEN b2.start_date >= t.today THEN b2.start_date
                    WHEN b2.rent_period = 'month' THEN (date_trunc('month', t.today::timestamp) + interval '1 month')::date
               END AS next_on
          FROM bookings b2
          JOIN universities u ON u.id = b2.university_id
          CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE u.timezone)::date AS today) t
         WHERE b2.status IN ('pending_payment', 'confirmed', 'checked_in') AND b2.rent_sen > 0
      ) n
     WHERE n.id = b.id AND n.next_on <= b.end_date;
    CREATE INDEX bookings_next_rent_idx ON bookings (next_rent_on) WHERE status IN ('confirmed', 'checked_in');

    ALTER TABLE invoices
      -- booking: the deposit and reservation fee, which confirm the booking
      ADD COLUMN kind                text NOT NULL DEFAULT 'booking' CHECK (kind IN ('booking', 'rent')),
      -- the days a rent invoice covers, first and last included
      ADD COLUMN period_start        date,
      ADD COLUMN period_end          date,
      ADD COLUMN overdue_notified_at timestamptz,
      ADD CHECK ((kind = 'rent') = (period_start IS NOT NULL AND period_end IS NOT NULL)),
      DROP CONSTRAINT invoices_booking_id_key;
    ALTER TABLE invoices ALTER COLUMN kind DROP DEFAULT;
    CREATE INDEX invoices_booking_idx ON invoices (booking_id);
    CREATE UNIQUE INDEX invoices_one_booking_key ON invoices (booking_id) WHERE kind = 'booking';
    -- the same days are never billed twice
    CREATE UNIQUE INDEX invoices_one_rent_key ON invoices (booking_id, period_start) WHERE kind = 'rent';
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  // Fails, changing nothing, once a booking has rent invoices: undoing this must not delete money records
  await qi.sequelize.query(`
    DROP INDEX invoices_booking_idx, invoices_one_booking_key, invoices_one_rent_key;
    ALTER TABLE invoices
      ADD CONSTRAINT invoices_booking_id_key UNIQUE (booking_id),
      DROP COLUMN kind, DROP COLUMN period_start, DROP COLUMN period_end, DROP COLUMN overdue_notified_at;
    ALTER TABLE bookings DROP COLUMN rent_sen, DROP COLUMN rent_period, DROP COLUMN next_rent_on;
  `);
};
