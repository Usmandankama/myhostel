import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Property } from "./property";
import type { University } from "./university";

/** The university's lease on a property it doesn't own. Dates are `YYYY-MM-DD`. */
export class HeadLease extends Model<InferAttributes<HeadLease>, InferCreationAttributes<HeadLease>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare propertyId: ForeignKey<Property["id"]>;
  declare landlordName: string;
  declare landlordContact: CreationOptional<string>;
  declare startDate: string;
  /** No booking may end after this. */
  declare endDate: string;
  declare monthlyRentSen: number;
  declare documentKey: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

HeadLease.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    landlordName: { type: DataTypes.TEXT, allowNull: false },
    landlordContact: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    // DATEONLY keeps them as YYYY-MM-DD strings, with no timezone shift
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: false },
    monthlyRentSen: { type: DataTypes.INTEGER, allowNull: false },
    documentKey: { type: DataTypes.TEXT },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "head_leases" },
);
