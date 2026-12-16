import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { User } from "./user";

export class AuditLog extends Model<InferAttributes<AuditLog>, InferCreationAttributes<AuditLog>> {
  declare id: CreationOptional<string>;
  declare universityId: CreationOptional<string | null>;
  declare actorId: CreationOptional<string | null>;
  /** Such as `member.invited` or `student.verified`. */
  declare action: string;
  declare entityType: string;
  declare entityId: CreationOptional<string | null>;
  /** What changed: `{ field: [before, after] }`, or details of the action. */
  declare changes: CreationOptional<Record<string, unknown>>;
  declare ip: CreationOptional<string | null>;
  declare userAgent: CreationOptional<string | null>;
  declare requestId: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;

  declare actor?: NonAttribute<User | null>;
}

AuditLog.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    universityId: { type: DataTypes.UUID },
    actorId: { type: DataTypes.UUID },
    action: { type: DataTypes.TEXT, allowNull: false },
    entityType: { type: DataTypes.TEXT, allowNull: false },
    entityId: { type: DataTypes.UUID },
    changes: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    ip: { type: DataTypes.TEXT },
    userAgent: { type: DataTypes.TEXT },
    requestId: { type: DataTypes.TEXT },
    createdAt: DataTypes.DATE,
  },
  { sequelize, tableName: "audit_logs", updatedAt: false },
);
