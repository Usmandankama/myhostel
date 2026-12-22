import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Milestone 4: invoices and payments taken at the housing office.
//
// Accepting an offer creates one invoice for the booking, with the deposit and reservation fee
// as they were at that moment. Paying it in full confirms the booking. Money records are never
// deleted: a payment entered by mistake is voided, and so is the invoice of a cancelled booking.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    -- the last invoice number each university has used
    CREATE TABLE invoice_counters (
      university_id  uuid PRIMARY KEY REFERENCES universities(id) ON DELETE CASCADE,
      last_number    integer NOT NULL
    );

    CREATE TABLE invoices (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id  uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      booking_id     uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
      number         text NOT NULL,
      -- list of { kind, amountSen }
      items          jsonb NOT NULL,
      total_sen      integer NOT NULL CHECK (total_sen > 0),
      -- sum of the invoice's payments that aren't voided
      paid_sen       integer NOT NULL DEFAULT 0 CHECK (paid_sen BETWEEN 0 AND total_sen),
      status         text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partially_paid', 'paid', 'void')),
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      UNIQUE (university_id, number)
    );
    CREATE INDEX invoices_university_status_idx ON invoices (university_id, status, created_at);

    CREATE TABLE payments (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      university_id   uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      invoice_id      uuid NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      amount_sen      integer NOT NULL CHECK (amount_sen > 0),
      method          text NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'card', 'cheque')),
      -- receipt, transfer or cheque number
      reference       text,
      -- the day the money was received, which can be before it was recorded
      paid_on         date NOT NULL,
      recorded_by_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      voided_at       timestamptz,
      void_reason     text,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      CHECK ((voided_at IS NULL) = (void_reason IS NULL))
    );
    CREATE INDEX payments_invoice_idx ON payments (invoice_id);

    -- Bookings already waiting for payment get the invoice they would have been given
    INSERT INTO invoices (university_id, booking_id, number, items, total_sen)
    SELECT b.university_id, b.id,
           'INV-' || lpad((row_number() OVER (PARTITION BY b.university_id ORDER BY b.created_at, b.id))::text, 6, '0'),
           CASE WHEN w.deposit_sen > 0 THEN jsonb_build_array(jsonb_build_object('kind', 'deposit', 'amountSen', w.deposit_sen)) ELSE '[]' END
           || CASE WHEN w.reservation_fee_sen > 0 THEN jsonb_build_array(jsonb_build_object('kind', 'reservation_fee', 'amountSen', w.reservation_fee_sen)) ELSE '[]' END,
           w.deposit_sen + w.reservation_fee_sen
      FROM bookings b
      JOIN offers o ON o.id = b.offer_id
      JOIN applications a ON a.id = o.application_id
      JOIN application_windows w ON w.id = a.window_id
     WHERE b.status = 'pending_payment' AND w.deposit_sen + w.reservation_fee_sen > 0;

    INSERT INTO invoice_counters (university_id, last_number)
    SELECT university_id, COUNT(*) FROM invoices GROUP BY university_id;

    -- and those with nothing to pay are confirmed, as new ones now are
    UPDATE bookings b SET status = 'confirmed', confirmed_at = now(), updated_at = now()
     WHERE b.status = 'pending_payment' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.booking_id = b.id);
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`DROP TABLE IF EXISTS payments, invoices, invoice_counters;`);
};
