import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { BillingPeriod, BookingStatus } from "./enums";
import type { Invoice } from "./invoice";
import type { Offer } from "./offer";
import type { Room } from "./room";
import type { University } from "./university";
import type { User } from "./user";

/** A student's place in a room for a tenancy, created when they accept an offer. Dates are `YYYY-MM-DD`. */
export class Booking extends Model<InferAttributes<Booking>, InferCreationAttributes<Booking>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare offerId: ForeignKey<Offer["id"]>;
  declare studentId: ForeignKey<User["id"]>;
  declare roomId: ForeignKey<Room["id"]>;
  declare startDate: string;
  declare endDate: string;
  declare status: CreationOptional<BookingStatus>;
  /** The room's price when the student accepted, per `rentPeriod`. Later price changes don't touch it. */
  declare rentSen: number;
  declare rentPeriod: BillingPeriod;
  /** `YYYY-MM-DD`, the first day not billed for yet; null when there's nothing more to bill. */
  declare nextRentOn: CreationOptional<string | null>;
  declare confirmedAt: CreationOptional<Date | null>;
  declare checkedInAt: CreationOptional<Date | null>;
  declare checkedOutAt: CreationOptional<Date | null>;
  declare cancelledAt: CreationOptional<Date | null>;
  declare cancelReason: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare offer?: NonAttribute<Offer>;
  declare student?: NonAttribute<User>;
  declare room?: NonAttribute<Room>;
  /** For the deposit and fee. Null when there was nothing to pay, or the booking is older than invoices. */
  declare invoice?: NonAttribute<Invoice | null>;
}

Booking.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: false },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "pending_payment" },
    rentSen: { type: DataTypes.INTEGER, allowNull: false },
    rentPeriod: { type: DataTypes.TEXT, allowNull: false },
    nextRentOn: { type: DataTypes.DATEONLY },
    confirmedAt: { type: DataTypes.DATE },
    checkedInAt: { type: DataTypes.DATE },
    checkedOutAt: { type: DataTypes.DATE },
    cancelledAt: { type: DataTypes.DATE },
    cancelReason: { type: DataTypes.TEXT },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "bookings" },
);
