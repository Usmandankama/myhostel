import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Block } from "./block";
import type { RoomStatus } from "./enums";
import type { RoomType } from "./room-type";
import type { University } from "./university";

export class Room extends Model<InferAttributes<Room>, InferCreationAttributes<Room>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare blockId: ForeignKey<Block["id"]>;
  declare roomTypeId: ForeignKey<RoomType["id"]>;
  /** Unique within its block, ignoring case. */
  declare number: string;
  declare floor: CreationOptional<number>;
  declare status: CreationOptional<RoomStatus>;
  /** Null: charge the room type's base price. */
  declare priceOverrideSen: CreationOptional<number | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare block?: NonAttribute<Block>;
  declare roomType?: NonAttribute<RoomType>;
}

Room.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    number: { type: DataTypes.TEXT, allowNull: false },
    floor: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "available" },
    priceOverrideSen: { type: DataTypes.INTEGER },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "rooms" },
);
