import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";

// `test` payments: a student pressing Pay now while there's no payment gateway. No money moves.

export const up: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  await qi.sequelize.query(`
    ALTER TABLE payments DROP CONSTRAINT payments_method_check,
      ADD CONSTRAINT payments_method_check CHECK (method IN ('cash', 'bank_transfer', 'card', 'cheque', 'test'));
  `);
};

export const down: MigrationFn<QueryInterface> = async ({ context: qi }) => {
  // Fails, changing nothing, while there are test payments
  await qi.sequelize.query(`
    ALTER TABLE payments DROP CONSTRAINT payments_method_check,
      ADD CONSTRAINT payments_method_check CHECK (method IN ('cash', 'bank_transfer', 'card', 'cheque'));
  `);
};
