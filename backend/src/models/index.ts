// Import models from here so their associations are always set up.
import { Announcement } from "./announcement";
import { AuditLog } from "./audit-log";
import { Membership } from "./membership";
import { Notification } from "./notification";
import { StudentProfile } from "./student-profile";
import { University } from "./university";
import { User } from "./user";
import { UserToken } from "./user-token";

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

export { Announcement, AuditLog, Membership, Notification, StudentProfile, University, User, UserToken };
export * from "./enums";
