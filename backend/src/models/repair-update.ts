import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { RepairStatus } from "./enums";
import type { Repair } from "./repair";
import type { University } from "./university";
import type { User } from "./user";

/** One entry in a repair's history: a note, a change of status, or both. Never edited. */
export class RepairUpdate extends Model<InferAttributes<RepairUpdate>, InferCreationAttributes<RepairUpdate>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare repairId: ForeignKey<Repair["id"]>;
  declare authorId: ForeignKey<User["id"] | null>;
  /** Who the student sees it's from, such as "Technician". */
  declare postedAs: string;
  declare note: CreationOptional<string>;
  /** Set when this update changed the status. */
  declare status: CreationOptional<RepairStatus | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare author?: NonAttribute<User | null>;
}

RepairUpdate.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    postedAs: { type: DataTypes.TEXT, allowNull: false },
    note: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    status: { type: DataTypes.TEXT },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "repair_updates" },
);
