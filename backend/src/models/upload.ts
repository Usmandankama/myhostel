import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { UploadPurpose } from "./enums";
import type { University } from "./university";

/** A storage key the API issued an upload URL for. See `claimUpload()` in `src/lib/uploads.ts`. */
export class Upload extends Model<InferAttributes<Upload>, InferCreationAttributes<Upload>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  declare userId: string | null;
  declare key: string;
  declare purpose: UploadPurpose;
  declare fileName: string;
  declare contentType: string;
  declare sizeBytes: number;
  declare createdAt: CreationOptional<Date>;
}

Upload.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    userId: { type: DataTypes.UUID },
    key: { type: DataTypes.TEXT, allowNull: false, unique: true },
    purpose: { type: DataTypes.TEXT, allowNull: false },
    fileName: { type: DataTypes.TEXT, allowNull: false },
    contentType: { type: DataTypes.TEXT, allowNull: false },
    sizeBytes: {
      type: DataTypes.BIGINT,
      allowNull: false,
      // bigint comes back from pg as a string
      get(this: Upload) {
        return Number(this.getDataValue("sizeBytes"));
      },
    },
    createdAt: DataTypes.DATE,
  },
  { sequelize, tableName: "uploads", updatedAt: false },
);
