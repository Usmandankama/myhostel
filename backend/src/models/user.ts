import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { UserStatus } from "./enums";
import type { Membership } from "./membership";

export class User extends Model<InferAttributes<User>, InferCreationAttributes<User>> {
  declare id: CreationOptional<string>;
  /** Always stored lowercased. */
  declare email: string;
  /** Null for invited staff who haven't chosen a password yet. */
  declare passwordHash: CreationOptional<string | null>;
  declare name: string;
  declare phone: CreationOptional<string | null>;
  declare emailVerifiedAt: CreationOptional<Date | null>;
  declare status: CreationOptional<UserStatus>;
  declare sessionsRevokedAt: CreationOptional<Date | null>;
  declare lastLoginAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare memberships?: NonAttribute<Membership[]>;
}

User.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    email: {
      type: DataTypes.TEXT,
      allowNull: false,
      set(value: string) {
        this.setDataValue("email", value.trim().toLowerCase());
      },
    },
    passwordHash: { type: DataTypes.TEXT },
    name: { type: DataTypes.TEXT, allowNull: false },
    phone: { type: DataTypes.TEXT },
    emailVerifiedAt: { type: DataTypes.DATE },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "active" },
    sessionsRevokedAt: { type: DataTypes.DATE },
    lastLoginAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "users" },
);
