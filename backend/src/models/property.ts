import { DataTypes, Model, type CreationOptional, type ForeignKey, type InferAttributes, type InferCreationAttributes, type NonAttribute } from "sequelize";
import { sequelize } from "../db/sequelize";
import type { Block } from "./block";
import type { NearbyKind, OwnershipType, PropertyStatus } from "./enums";
import type { University } from "./university";
import type { User } from "./user";

/** Something useful close to a property, from OpenStreetMap. */
export interface NearbyPlace {
  kind: NearbyKind;
  name: string;
  lat: number;
  lng: number;
  /** In a straight line, not by road. */
  distanceM: number;
}

/** A hostel or residence. Students only see active ones. */
export class Property extends Model<InferAttributes<Property>, InferCreationAttributes<Property>> {
  declare id: CreationOptional<string>;
  declare universityId: ForeignKey<University["id"]>;
  /** The staff member in charge, shown to students. Access still comes from `Membership.propertyIds`. */
  declare managerId: CreationOptional<string | null>;
  declare name: string;
  declare campus: CreationOptional<string | null>;
  declare address: string;
  declare lat: CreationOptional<number | null>;
  declare lng: CreationOptional<number | null>;
  declare ownershipType: OwnershipType;
  declare amenities: CreationOptional<string[]>;
  declare description: CreationOptional<string>;
  declare status: CreationOptional<PropertyStatus>;
  /** Nearest first. Belongs to the current coordinates: cleared when they change. */
  declare nearby: CreationOptional<NearbyPlace[]>;
  declare nearbyUpdatedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare manager?: NonAttribute<User | null>;
  declare university?: NonAttribute<University>;
  declare blocks?: NonAttribute<Block[]>;
}

// numeric comes back from pg as a string
const coordinate = (name: "lat" | "lng") => ({
  type: DataTypes.DECIMAL(9, 6),
  get(this: Property) {
    const raw = this.getDataValue(name) as unknown;
    return raw === null || raw === undefined ? null : Number(raw);
  },
});

Property.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    managerId: { type: DataTypes.UUID },
    name: { type: DataTypes.TEXT, allowNull: false },
    campus: { type: DataTypes.TEXT },
    address: { type: DataTypes.TEXT, allowNull: false },
    lat: coordinate("lat"),
    lng: coordinate("lng"),
    ownershipType: { type: DataTypes.TEXT, allowNull: false },
    amenities: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: "active" },
    nearby: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    nearbyUpdatedAt: { type: DataTypes.DATE },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "properties" },
);
