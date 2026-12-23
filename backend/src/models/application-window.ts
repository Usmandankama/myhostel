import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { WindowStatus } from "./enums";
import type { University } from "./university";

/**
 * A round of applications, such as "Sem 1 2027/28". Students apply while it's open and between
 * `opensAt` and `closesAt`; bookings made from it run from `tenancyStart` to `tenancyEnd`.
 */
export class ApplicationWindow extends Model<InferAttributes<ApplicationWindow>, InferCreationAttributes<ApplicationWindow>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare name: string;
  declare opensAt: Date;
  declare closesAt: Date;
  /** `YYYY-MM-DD` */
  declare tenancyStart: string;
  /** `YYYY-MM-DD` */
  declare tenancyEnd: string;
  /** How long a student has to accept an offer. */
  declare offerExpiryHours: CreationOptional<number>;
  /** How many days a student has to pay after accepting. */
  declare paymentDueDays: CreationOptional<number>;
  declare depositSen: CreationOptional<number>;
  declare reservationFeeSen: CreationOptional<number>;
  declare status: CreationOptional<WindowStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  /** Open, and now is between the opening and closing times. */
  isAccepting(now = new Date()) {
    return this.status === "open" && this.opensAt <= now && now < this.closesAt;
  }
}

ApplicationWindow.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    name: { type: DataTypes.TEXT, allowNull: false },
    opensAt: { type: DataTypes.DATE, allowNull: false },
    closesAt: { type: DataTypes.DATE, allowNull: false },
    tenancyStart: { type: DataTypes.DATEONLY, allowNull: false },
    tenancyEnd: { type: DataTypes.DATEONLY, allowNull: false },
    offerExpiryHours: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 72 },
    paymentDueDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 7 },
    depositSen: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    reservationFeeSen: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "draft" },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "application_windows" },
);
