import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { ApplicationWindow } from "./application-window";
import type { ApplicationStatus } from "./enums";
import type { Offer } from "./offer";
import type { University } from "./university";
import type { User } from "./user";

/** One choice in an application, first choice first. */
export interface Preference {
  propertyId: string;
  roomTypeId: string;
}

/** A student's request for a room in one window. One per student per window. */
export class Application extends Model<InferAttributes<Application>, InferCreationAttributes<Application>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare windowId: ForeignKey<ApplicationWindow["id"]>;
  declare studentId: ForeignKey<User["id"]>;
  declare status: CreationOptional<ApplicationStatus>;
  declare preferences: CreationOptional<Preference[]>;
  declare submittedAt: CreationOptional<Date | null>;
  /** The staff member who approved or rejected it. */
  declare reviewerId: CreationOptional<string | null>;
  declare reviewNote: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare window?: NonAttribute<ApplicationWindow>;
  declare student?: NonAttribute<User>;
  declare reviewer?: NonAttribute<User | null>;
  declare offers?: NonAttribute<Offer[]>;
}

Application.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "draft" },
    preferences: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    submittedAt: { type: DataTypes.DATE },
    reviewerId: { type: DataTypes.UUID },
    reviewNote: { type: DataTypes.TEXT },
    reviewedAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "applications" },
);
