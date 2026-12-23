import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { MediaKind, MediaOwnerType } from "./enums";
import type { MediaLink } from "./media-link";
import type { University } from "./university";

/** A photo, video or panorama of a property, room type or room. */
export class Media extends Model<InferAttributes<Media>, InferCreationAttributes<Media>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare ownerType: MediaOwnerType;
  /** Id of the property, room type or room. */
  declare ownerId: string;
  declare kind: MediaKind;
  declare storageKey: string;
  /** A smaller copy of a large panorama, for phones. */
  declare smallStorageKey: CreationOptional<string | null>;
  declare caption: CreationOptional<string>;
  /** Lowest first; the first photo is the cover. */
  declare sortOrder: CreationOptional<number>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  /** Arrows from this panorama to others. */
  declare links?: NonAttribute<MediaLink[]>;
}

Media.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    ownerType: { type: DataTypes.TEXT, allowNull: false },
    ownerId: { type: DataTypes.UUID, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false },
    storageKey: { type: DataTypes.TEXT, allowNull: false },
    smallStorageKey: { type: DataTypes.TEXT },
    caption: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "media" },
);
