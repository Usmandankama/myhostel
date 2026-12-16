import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { UniversityStatus } from "./enums";

export class University extends Model<InferAttributes<University>, InferCreationAttributes<University>> {
  declare id: CreationOptional<string>;
  declare slug: string;
  declare name: string;
  declare logoUrl: CreationOptional<string | null>;
  declare primaryColour: CreationOptional<string | null>;
  declare timezone: CreationOptional<string>;
  declare settings: CreationOptional<Record<string, unknown>>;
  declare status: CreationOptional<UniversityStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

University.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    slug: { type: DataTypes.TEXT, allowNull: false, unique: true },
    name: { type: DataTypes.TEXT, allowNull: false },
    logoUrl: { type: DataTypes.TEXT },
    primaryColour: { type: DataTypes.TEXT },
    timezone: { type: DataTypes.TEXT, allowNull: false, defaultValue: "Asia/Kuala_Lumpur" },
    settings: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "active" },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "universities" },
);
