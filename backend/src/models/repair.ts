import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Booking } from "./booking";
import type { RepairCategory, RepairPriority, RepairStatus } from "./enums";
import type { RepairUpdate } from "./repair-update";
import type { University } from "./university";

/** Something broken in a room, reported by the student living there. Its booking says who and where. */
export class Repair extends Model<InferAttributes<Repair>, InferCreationAttributes<Repair>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare bookingId: ForeignKey<Booking["id"]>;
  declare title: string;
  declare description: CreationOptional<string>;
  declare category: RepairCategory;
  declare priority: CreationOptional<RepairPriority>;
  declare status: CreationOptional<RepairStatus>;
  /** When it was resolved or cancelled. */
  declare closedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare booking?: NonAttribute<Booking>;
  declare updates?: NonAttribute<RepairUpdate[]>;
}

Repair.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    title: { type: DataTypes.TEXT, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    category: { type: DataTypes.TEXT, allowNull: false },
    priority: { type: DataTypes.TEXT, allowNull: false, defaultValue: "normal" },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "reported" },
    closedAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "repairs" },
);
