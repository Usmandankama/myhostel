import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { GenderRestriction } from "./enums";
import type { Property } from "./property";
import type { University } from "./university";

/** A building or wing of a property. Its gender restriction applies to every room in it. */
export class Block extends Model<InferAttributes<Block>, InferCreationAttributes<Block>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare propertyId: ForeignKey<Property["id"]>;
  declare name: string;
  declare genderRestriction: CreationOptional<GenderRestriction>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare property?: NonAttribute<Property>;
}

Block.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    name: { type: DataTypes.TEXT, allowNull: false },
    genderRestriction: { type: DataTypes.TEXT, allowNull: false, defaultValue: "mixed" },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "blocks" },
);
