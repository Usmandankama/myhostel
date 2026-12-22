import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { BillingPeriod } from "./enums";
import type { University } from "./university";

/** A kind of room shared across the university's properties, such as "Single en-suite". */
export class RoomType extends Model<InferAttributes<RoomType>, InferCreationAttributes<RoomType>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare name: string;
  /** Beds in the room. */
  declare capacity: number;
  /** Price per `billingPeriod`, in sen. */
  declare basePriceSen: number;
  declare billingPeriod: BillingPeriod;
  declare amenities: CreationOptional<string[]>;
  declare description: CreationOptional<string>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare university?: NonAttribute<University>;
}

RoomType.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    name: { type: DataTypes.TEXT, allowNull: false },
    capacity: { type: DataTypes.INTEGER, allowNull: false },
    basePriceSen: { type: DataTypes.INTEGER, allowNull: false },
    billingPeriod: { type: DataTypes.TEXT, allowNull: false },
    amenities: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "room_types" },
);
