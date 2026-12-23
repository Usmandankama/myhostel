import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// Payment deadlines. An invoice is due a number of days after the student accepts the offer, set on
// the application window. Students are reminded before it; if nothing has been paid by the end of that
// day, the booking is cancelled and its bed is free again (modules/payments/deadlines.ts).

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE application_windows
      ADD COLUMN payment_due_days integer NOT NULL DEFAULT 7 CHECK (payment_due_days BETWEEN 1 AND 90);

    ALTER TABLE invoices
      -- the last day to pay, in the university's timezone
      ADD COLUMN due_on date,
      -- when the student was reminded of the current due date
      ADD COLUMN reminded_at timestamptz;

    -- Nobody was told of a deadline for these, so they get a full week from now
    UPDATE invoices i SET due_on = (now() AT TIME ZONE u.timezone)::date + 7
      FROM universities u WHERE u.id = i.university_id;
    ALTER TABLE invoices ALTER COLUMN due_on SET NOT NULL;
    CREATE INDEX invoices_due_idx ON invoices (due_on) WHERE status IN ('unpaid', 'partially_paid');
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE invoices DROP COLUMN due_on, DROP COLUMN reminded_at;
    ALTER TABLE application_windows DROP COLUMN payment_due_days;
  `);
};
