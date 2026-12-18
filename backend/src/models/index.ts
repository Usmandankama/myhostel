// Import models from here so their associations are always set up.
import { Announcement } from "./announcement";
import { AuditLog } from "./audit-log";
import { Block } from "./block";
import { HeadLease } from "./head-lease";
import { Media } from "./media";
import { Membership } from "./membership";
import { Notification } from "./notification";
import { Property } from "./property";
import { Room } from "./room";
import { RoomType } from "./room-type";
import { StudentProfile } from "./student-profile";
import { University } from "./university";
import { User } from "./user";
import { UserToken } from "./user-token";
import { Upload } from "./upload";

User.hasMany(Membership, { foreignKey: "userId", as: "memberships" });
Membership.belongsTo(User, { foreignKey: "userId", as: "user" });
University.hasMany(Membership, { foreignKey: "universityId", as: "memberships" });
Membership.belongsTo(University, { foreignKey: "universityId", as: "university" });

User.hasMany(UserToken, { foreignKey: "userId", as: "tokens" });
UserToken.belongsTo(User, { foreignKey: "userId", as: "user" });

User.hasMany(StudentProfile, { foreignKey: "userId", as: "studentProfiles" });
StudentProfile.belongsTo(User, { foreignKey: "userId", as: "user" });
StudentProfile.belongsTo(University, { foreignKey: "universityId", as: "university" });
// Joined on user id; always filter the include by universityId as well.
Membership.hasOne(StudentProfile, { foreignKey: "userId", sourceKey: "userId", as: "studentProfile", constraints: false });

User.hasMany(Notification, { foreignKey: "userId", as: "notifications" });
Notification.belongsTo(User, { foreignKey: "userId", as: "user" });

Announcement.belongsTo(University, { foreignKey: "universityId", as: "university" });
Announcement.belongsTo(User, { foreignKey: "authorId", as: "author" });

AuditLog.belongsTo(User, { foreignKey: "actorId", as: "actor" });

// ---------- Properties and rooms ----------

Property.belongsTo(University, { foreignKey: "universityId", as: "university" });
Property.belongsTo(User, { foreignKey: "managerId", as: "manager" });
Property.hasMany(Block, { foreignKey: "propertyId", as: "blocks" });
Block.belongsTo(Property, { foreignKey: "propertyId", as: "property" });
Property.hasMany(HeadLease, { foreignKey: "propertyId", as: "headLeases" });
HeadLease.belongsTo(Property, { foreignKey: "propertyId", as: "property" });

Block.hasMany(Room, { foreignKey: "blockId", as: "rooms" });
Room.belongsTo(Block, { foreignKey: "blockId", as: "block" });
RoomType.hasMany(Room, { foreignKey: "roomTypeId", as: "rooms" });
Room.belongsTo(RoomType, { foreignKey: "roomTypeId", as: "roomType" });

// Every table carries university_id, so each model needs it as an attribute
Block.belongsTo(University, { foreignKey: "universityId", as: "university" });
Room.belongsTo(University, { foreignKey: "universityId", as: "university" });
HeadLease.belongsTo(University, { foreignKey: "universityId", as: "university" });
RoomType.belongsTo(University, { foreignKey: "universityId", as: "university" });
Media.belongsTo(University, { foreignKey: "universityId", as: "university" });
Upload.belongsTo(University, { foreignKey: "universityId", as: "university" });

export {
  Announcement,
  AuditLog,
  Block,
  HeadLease,
  Media,
  Membership,
  Notification,
  Property,
  Room,
  RoomType,
  StudentProfile,
  University,
  Upload,
  User,
  UserToken,
};
export * from "./enums";
