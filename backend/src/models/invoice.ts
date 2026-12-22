import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Booking } from "./booking";
import type { InvoiceItemKind, InvoiceStatus } from "./enums";
import type { Payment } from "./payment";
import type { University } from "./university";

export interface InvoiceItem {
  kind: InvoiceItemKind;
  amountSen: number;
}

/**
 * What a student owes for a booking, copied from the application window when they accept the offer.
 * `paidSen` is the sum of its payments that aren't voided; change it only in modules/payments/service.ts.
 */
export class Invoice extends Model<InferAttributes<Invoice>, InferCreationAttributes<Invoice>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare bookingId: ForeignKey<Booking["id"]>;
  /** `INV-000001`, counting up within each university. */
  declare number: string;
  declare items: InvoiceItem[];
  declare totalSen: number;
  declare paidSen: CreationOptional<number>;
  declare status: CreationOptional<InvoiceStatus>;
  /** `YYYY-MM-DD`, the last day to pay in the university's timezone. */
  declare dueOn: string;
  /** When the student was reminded of this due date; cleared when it moves. */
  declare remindedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare booking?: NonAttribute<Booking>;
  declare payments?: NonAttribute<Payment[]>;

  /** Still to pay. Nothing is owed on a void invoice. */
  balanceSen(): number {
    return this.status === "void" ? 0 : this.totalSen - this.paidSen;
  }
}

Invoice.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    number: { type: DataTypes.TEXT, allowNull: false },
    items: { type: DataTypes.JSONB, allowNull: false },
    totalSen: { type: DataTypes.INTEGER, allowNull: false },
    paidSen: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "unpaid" },
    dueOn: { type: DataTypes.DATEONLY, allowNull: false },
    remindedAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "invoices" },
);
