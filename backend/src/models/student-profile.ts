import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Gender } from "./enums";
import type { University } from "./university";
import type { User } from "./user";

/** A student's details at one university. `verifiedAt` is set when the housing office confirms enrolment. */
export class StudentProfile extends Model<InferAttributes<StudentProfile>, InferCreationAttributes<StudentProfile>> {
  declare id: CreationOptional<string>;
  declare userId: ForeignKey<User["id"]>;
  declare universityId: ForeignKey<University["id"]>;
  declare matricNumber: string;
  declare programme: string;
  declare gender: Gender;
  declare emergencyContactName: string;
  declare emergencyContactPhone: string;
  declare emergencyContactRelationship: string;
  declare idDocumentKey: CreationOptional<string | null>;
  declare verifiedAt: CreationOptional<Date | null>;
  declare verifiedById: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
}

StudentProfile.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    matricNumber: { type: DataTypes.TEXT, allowNull: false },
    programme: { type: DataTypes.TEXT, allowNull: false },
    gender: { type: DataTypes.TEXT, allowNull: false },
    emergencyContactName: { type: DataTypes.TEXT, allowNull: false },
    emergencyContactPhone: { type: DataTypes.TEXT, allowNull: false },
    emergencyContactRelationship: { type: DataTypes.TEXT, allowNull: false },
    idDocumentKey: { type: DataTypes.TEXT },
    verifiedAt: { type: DataTypes.DATE },
    verifiedById: { type: DataTypes.UUID },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "student_profiles" },
);
