import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Media } from "./media";

/** An arrow in one panorama that leads to another panorama of the same property, room type or room. */
export class MediaLink extends Model<InferAttributes<MediaLink>, InferCreationAttributes<MediaLink>> {
  declare id: CreationOptional<string>;
  declare fromMediaId: ForeignKey<Media["id"]>;
  declare toMediaId: ForeignKey<Media["id"]>;
  /** Degrees from the panorama's centre, positive to the right. */
  declare yaw: number;
  /** Degrees from the horizon, positive upwards. */
  declare pitch: number;
  declare createdAt: CreationOptional<Date>;
}

MediaLink.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    yaw: { type: DataTypes.DOUBLE, allowNull: false },
    pitch: { type: DataTypes.DOUBLE, allowNull: false },
    createdAt: DataTypes.DATE,
  },
  { sequelize, tableName: "media_links", updatedAt: false },
);
