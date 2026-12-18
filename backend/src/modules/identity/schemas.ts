import { t, type Static } from "elysia";
import { DateTime, Uuid, iso, isoOrNull, oneOf } from "../../lib/http";
import { fileUrl } from "../../lib/storage";
import {
  GENDERS,
  MEMBERSHIP_STATUSES,
  ROLES,
  type Announcement,
  type AuditLog,
  type Membership,
  type Notification,
  type StudentProfile,
  type University,
  type User,
} from "../../models";

// Response shapes for the Identity milestone, and the functions that build them from models.
// Dates are ISO 8601 strings in UTC.

const Nullable = <T extends Parameters<typeof t.Nullable>[0]>(s: T) => t.Nullable(s);
export const RoleSchema = oneOf(ROLES);
export const GenderSchema = oneOf(GENDERS);
export const MembershipStatusSchema = oneOf(MEMBERSHIP_STATUSES);

// ---------- Users ----------

export const UserSchema = t.Object({
  id: Uuid,
  email: t.String(),
  name: t.String(),
  phone: Nullable(t.String()),
  emailVerified: t.Boolean(),
  createdAt: DateTime,
});

export const toUser = (u: User): Static<typeof UserSchema> => ({
  id: u.id,
  email: u.email,
  name: u.name,
  phone: u.phone ?? null,
  emailVerified: !!u.emailVerifiedAt,
  createdAt: iso(u.createdAt),
});

/** One entry of `/v1/me` memberships. */
export const MeMembershipSchema = t.Object({
  universityId: Uuid,
  slug: t.String(),
  name: t.String(),
  logoUrl: Nullable(t.String()),
  timezone: t.String(),
  role: RoleSchema,
  propertyIds: t.Array(Uuid),
});

export const toMeMembership = (m: Membership): Static<typeof MeMembershipSchema> => ({
  universityId: m.universityId,
  slug: m.university!.slug,
  name: m.university!.name,
  logoUrl: m.university!.logoUrl ?? null,
  timezone: m.university!.timezone,
  role: m.role,
  propertyIds: m.propertyIds,
});

// ---------- University ----------

export const UniversitySchema = t.Object({
  id: Uuid,
  slug: t.String(),
  name: t.String(),
  logoUrl: Nullable(t.String()),
  primaryColour: Nullable(t.String()),
  timezone: t.String(),
  settings: t.Record(t.String(), t.Unknown()),
});

export const toUniversity = (u: University): Static<typeof UniversitySchema> => ({
  id: u.id,
  slug: u.slug,
  name: u.name,
  logoUrl: u.logoUrl ?? null,
  primaryColour: u.primaryColour ?? null,
  timezone: u.timezone,
  settings: u.settings ?? {},
});

// ---------- Student profiles ----------

export const EmergencyContactSchema = t.Object({
  name: t.String({ minLength: 1, maxLength: 120 }),
  phone: t.String({ minLength: 6, maxLength: 30 }),
  relationship: t.String({ minLength: 1, maxLength: 60 }),
});

export const StudentProfileSchema = t.Object({
  id: Uuid,
  matricNumber: t.String(),
  programme: t.String(),
  gender: GenderSchema,
  emergencyContact: EmergencyContactSchema,
  /** Storage key of the uploaded ID document; send it back unchanged to keep the document. */
  idDocumentKey: Nullable(t.String()),
  /** Short-lived link to the ID document. */
  idDocumentUrl: Nullable(t.String()),
  verified: t.Boolean(),
  verifiedAt: Nullable(DateTime),
  updatedAt: DateTime,
});

export const toStudentProfile = (p: StudentProfile): Static<typeof StudentProfileSchema> => ({
  id: p.id,
  matricNumber: p.matricNumber,
  programme: p.programme,
  gender: p.gender,
  emergencyContact: {
    name: p.emergencyContactName,
    phone: p.emergencyContactPhone,
    relationship: p.emergencyContactRelationship,
  },
  idDocumentKey: p.idDocumentKey ?? null,
  idDocumentUrl: fileUrl(p.idDocumentKey),
  verified: !!p.verifiedAt,
  verifiedAt: isoOrNull(p.verifiedAt),
  updatedAt: iso(p.updatedAt),
});

/** A student in the admin's list. `id` is the user id. */
export const StudentListItemSchema = t.Object({
  id: Uuid,
  name: t.String(),
  email: t.String(),
  phone: Nullable(t.String()),
  emailVerified: t.Boolean(),
  status: MembershipStatusSchema,
  joinedAt: DateTime,
  profile: Nullable(StudentProfileSchema),
});

export const toStudentListItem = (m: Membership): Static<typeof StudentListItemSchema> => ({
  id: m.userId,
  name: m.user!.name,
  email: m.user!.email,
  phone: m.user!.phone ?? null,
  emailVerified: !!m.user!.emailVerifiedAt,
  status: m.status,
  joinedAt: iso(m.createdAt),
  profile: m.studentProfile ? toStudentProfile(m.studentProfile) : null,
});

// ---------- Staff members ----------

/** A staff member. `id` is the user id. */
export const MemberSchema = t.Object({
  id: Uuid,
  name: t.String(),
  email: t.String(),
  phone: Nullable(t.String()),
  role: RoleSchema,
  propertyIds: t.Array(Uuid),
  status: MembershipStatusSchema,
  /** True until an invited person chooses their password. */
  invitePending: t.Boolean(),
  createdAt: DateTime,
});

export const toMember = (m: Membership): Static<typeof MemberSchema> => ({
  id: m.userId,
  name: m.user!.name,
  email: m.user!.email,
  phone: m.user!.phone ?? null,
  role: m.role,
  propertyIds: m.propertyIds,
  status: m.status,
  invitePending: !m.user!.passwordHash,
  createdAt: iso(m.createdAt),
});

// ---------- Notifications ----------

export const NotificationSchema = t.Object({
  id: Uuid,
  type: t.String(),
  title: t.String(),
  body: t.String(),
  link: Nullable(t.String()),
  read: t.Boolean(),
  readAt: Nullable(DateTime),
  createdAt: DateTime,
});

export const toNotification = (n: Notification): Static<typeof NotificationSchema> => ({
  id: n.id,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link ?? null,
  read: !!n.readAt,
  readAt: isoOrNull(n.readAt),
  createdAt: iso(n.createdAt),
});

// ---------- Announcements ----------

const PersonRef = t.Object({ id: Uuid, name: t.String() });

export const AnnouncementSchema = t.Object({
  id: Uuid,
  /** Null: for every student of the university. */
  propertyId: Nullable(Uuid),
  title: t.String(),
  body: t.String(),
  author: Nullable(PersonRef),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toAnnouncement = (a: Announcement): Static<typeof AnnouncementSchema> => ({
  id: a.id,
  propertyId: a.propertyId ?? null,
  title: a.title,
  body: a.body,
  author: a.author ? { id: a.author.id, name: a.author.name } : null,
  createdAt: iso(a.createdAt),
  updatedAt: iso(a.updatedAt),
});

// ---------- Audit log ----------

export const AuditLogSchema = t.Object({
  id: Uuid,
  action: t.String(),
  entityType: t.String(),
  entityId: Nullable(Uuid),
  changes: t.Record(t.String(), t.Unknown()),
  actor: Nullable(t.Object({ id: Uuid, name: t.String(), email: t.String() })),
  ip: Nullable(t.String()),
  userAgent: Nullable(t.String()),
  requestId: Nullable(t.String()),
  createdAt: DateTime,
});

export const toAuditLog = (l: AuditLog): Static<typeof AuditLogSchema> => ({
  id: l.id,
  action: l.action,
  entityType: l.entityType,
  entityId: l.entityId ?? null,
  changes: l.changes,
  actor: l.actor ? { id: l.actor.id, name: l.actor.name, email: l.actor.email } : null,
  ip: l.ip ?? null,
  userAgent: l.userAgent ?? null,
  requestId: l.requestId ?? null,
  createdAt: iso(l.createdAt),
});
