// Import models from here so their associations are always set up.
import { Announcement } from "./announcement";
import { Application } from "./application";
import { ApplicationWindow } from "./application-window";
import { AuditLog } from "./audit-log";
import { Block } from "./block";
import { Booking } from "./booking";
import { HeadLease } from "./head-lease";
import { Invoice } from "./invoice";
import { Media } from "./media";
import { MediaLink } from "./media-link";
import { Membership } from "./membership";
import { Notification } from "./notification";
import { Offer } from "./offer";
import { Payment } from "./payment";
import { Property } from "./property";
import { Repair } from "./repair";
import { RepairUpdate } from "./repair-update";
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
Media.hasMany(MediaLink, { foreignKey: "fromMediaId", as: "links" });
MediaLink.belongsTo(Media, { foreignKey: "fromMediaId", as: "from" });
MediaLink.belongsTo(Media, { foreignKey: "toMediaId", as: "to" });
Upload.belongsTo(University, { foreignKey: "universityId", as: "university" });

// ---------- Applications and bookings ----------

ApplicationWindow.belongsTo(University, { foreignKey: "universityId", as: "university" });
ApplicationWindow.hasMany(Application, { foreignKey: "windowId", as: "applications" });
Application.belongsTo(ApplicationWindow, { foreignKey: "windowId", as: "window" });
Application.belongsTo(University, { foreignKey: "universityId", as: "university" });
Application.belongsTo(User, { foreignKey: "studentId", as: "student" });
Application.belongsTo(User, { foreignKey: "reviewerId", as: "reviewer" });
Application.hasMany(Offer, { foreignKey: "applicationId", as: "offers" });

Offer.belongsTo(Application, { foreignKey: "applicationId", as: "application" });
Offer.belongsTo(University, { foreignKey: "universityId", as: "university" });
Offer.belongsTo(Room, { foreignKey: "roomId", as: "room" });
Offer.hasOne(Booking, { foreignKey: "offerId", as: "booking" });

Booking.belongsTo(Offer, { foreignKey: "offerId", as: "offer" });
Booking.belongsTo(University, { foreignKey: "universityId", as: "university" });
Booking.belongsTo(User, { foreignKey: "studentId", as: "student" });
Booking.belongsTo(Room, { foreignKey: "roomId", as: "room" });

// ---------- Invoices and payments ----------

// Its deposit and fee invoice; rent invoices are found by booking id
Booking.hasOne(Invoice, { foreignKey: "bookingId", as: "invoice", scope: { kind: "booking" } });
Invoice.belongsTo(Booking, { foreignKey: "bookingId", as: "booking" });
Invoice.belongsTo(University, { foreignKey: "universityId", as: "university" });
Invoice.hasMany(Payment, { foreignKey: "invoiceId", as: "payments" });
Payment.belongsTo(Invoice, { foreignKey: "invoiceId", as: "invoice" });
Payment.belongsTo(University, { foreignKey: "universityId", as: "university" });
Payment.belongsTo(User, { foreignKey: "recordedById", as: "recordedBy" });

// ---------- Repair requests ----------

Repair.belongsTo(Booking, { foreignKey: "bookingId", as: "booking" });
Repair.belongsTo(University, { foreignKey: "universityId", as: "university" });
Repair.hasMany(RepairUpdate, { foreignKey: "repairId", as: "updates" });
RepairUpdate.belongsTo(Repair, { foreignKey: "repairId", as: "repair" });
RepairUpdate.belongsTo(University, { foreignKey: "universityId", as: "university" });
RepairUpdate.belongsTo(User, { foreignKey: "authorId", as: "author" });

export {
  Announcement,
  Application,
  ApplicationWindow,
  AuditLog,
  Block,
  Booking,
  HeadLease,
  Invoice,
  Media,
  MediaLink,
  Membership,
  Notification,
  Offer,
  Payment,
  Property,
  Repair,
  RepairUpdate,
  Room,
  RoomType,
  StudentProfile,
  University,
  Upload,
  User,
  UserToken,
};
export * from "./enums";
export type { Preference } from "./application";
export type { NearbyPlace } from "./property";
export type { InvoiceItem } from "./invoice";
