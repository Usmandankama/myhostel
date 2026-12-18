import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Application } from "./application";
import type { Booking } from "./booking";
import type { OfferStatus } from "./enums";
import type { Room } from "./room";
import type { University } from "./university";

/** A room offered to an approved application. A pending offer holds a bed until it expires. */
export class Offer extends Model<InferAttributes<Offer>, InferCreationAttributes<Offer>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare applicationId: ForeignKey<Application["id"]>;
  declare roomId: ForeignKey<Room["id"]>;
  declare expiresAt: Date;
  declare status: CreationOptional<OfferStatus>;
  declare respondedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare application?: NonAttribute<Application>;
  declare room?: NonAttribute<Room>;
  declare booking?: NonAttribute<Booking | null>;

  /** Pending offers past their expiry count as expired even before the sweep marks them. */
  effectiveStatus(now = new Date()): OfferStatus {
    return this.status === "pending" && this.expiresAt <= now ? "expired" : this.status;
  }
}

Offer.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "pending" },
    respondedAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "offers" },
);
