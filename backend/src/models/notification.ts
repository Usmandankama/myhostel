import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { User } from "./user";

export class Notification extends Model<InferAttributes<Notification>, InferCreationAttributes<Notification>> {
  declare id: CreationOptional<string>;
  declare userId: ForeignKey<User["id"]>;
  /** Null for notifications that aren't about one university. */
  declare universityId: CreationOptional<string | null>;
  /** Machine-readable kind, such as `student.verified`. */
  declare type: string;
  declare title: string;
  declare body: CreationOptional<string>;
  /** Path in the web app to open, such as `/profile`. */
  declare link: CreationOptional<string | null>;
  declare readAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
}

Notification.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    universityId: { type: DataTypes.UUID },
    type: { type: DataTypes.TEXT, allowNull: false },
    title: { type: DataTypes.TEXT, allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    link: { type: DataTypes.TEXT },
    readAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
  },
  { sequelize, tableName: "notifications", updatedAt: false },
);
