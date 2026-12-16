import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { MembershipStatus, Role } from "./enums";
import type { StudentProfile } from "./student-profile";
import type { University } from "./university";
import type { User } from "./user";

/** A user's role in one university. A user has at most one membership per university. */
export class Membership extends Model<InferAttributes<Membership>, InferCreationAttributes<Membership>> {
  declare id: CreationOptional<string>;
  declare userId: ForeignKey<User["id"]>;
  declare universityId: ForeignKey<University["id"]>;
  declare role: Role;
  /** Properties a property manager runs. Empty for other roles. */
  declare propertyIds: CreationOptional<string[]>;
  declare status: CreationOptional<MembershipStatus>;
  declare invitedById: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
  declare university?: NonAttribute<University>;
  declare studentProfile?: NonAttribute<StudentProfile | null>;
}

Membership.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    role: { type: DataTypes.TEXT, allowNull: false },
    propertyIds: { type: DataTypes.ARRAY(DataTypes.UUID), allowNull: false, defaultValue: [] },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "active" },
    invitedById: { type: DataTypes.UUID },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "memberships" },
);
