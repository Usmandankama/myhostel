import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { PaymentMethod } from "./enums";
import type { Invoice } from "./invoice";
import type { University } from "./university";
import type { User } from "./user";

/** Money received for an invoice. Never edited or deleted: void a wrong one and record it again. */
export class Payment extends Model<InferAttributes<Payment>, InferCreationAttributes<Payment>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare invoiceId: ForeignKey<Invoice["id"]>;
  declare amountSen: number;
  declare method: PaymentMethod;
  /** Receipt, transfer or cheque number. */
  declare reference: CreationOptional<string | null>;
  /** `YYYY-MM-DD`, the day the money was received. */
  declare paidOn: string;
  declare recordedById: ForeignKey<User["id"] | null>;
  declare voidedAt: CreationOptional<Date | null>;
  declare voidReason: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare invoice?: NonAttribute<Invoice>;
  declare recordedBy?: NonAttribute<User | null>;
}

Payment.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    amountSen: { type: DataTypes.INTEGER, allowNull: false },
    method: { type: DataTypes.TEXT, allowNull: false },
    reference: { type: DataTypes.TEXT },
    paidOn: { type: DataTypes.DATEONLY, allowNull: false },
    voidedAt: { type: DataTypes.DATE },
    voidReason: { type: DataTypes.TEXT },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "payments" },
);
