// Enum values shared by models, request schemas and the frontend (through Eden types).

export const ROLES = ["student", "property_manager", "uni_admin", "platform_admin"] as const;
export type Role = (typeof ROLES)[number];

/** Roles a university admin can give staff through /v1/members. */
export const STAFF_ROLES = ["property_manager", "uni_admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const MEMBERSHIP_STATUSES = ["active", "revoked"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const USER_STATUSES = ["active", "disabled"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const UNIVERSITY_STATUSES = ["active", "suspended"] as const;
export type UniversityStatus = (typeof UNIVERSITY_STATUSES)[number];

export const TOKEN_PURPOSES = ["verify_email", "reset_password", "invite"] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];

// ---------- Properties and rooms (milestone 2) ----------

export const PROPERTY_STATUSES = ["active", "inactive"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const OWNERSHIP_TYPES = ["owned", "leased"] as const;
export type OwnershipType = (typeof OWNERSHIP_TYPES)[number];

/** Kinds of places listed near a property. `metro` is a rapid transit station that names no line. */
export const NEARBY_KINDS = ["mrt", "lrt", "monorail", "metro", "train", "bus", "university", "grocery"] as const;
export type NearbyKind = (typeof NEARBY_KINDS)[number];

export const GENDER_RESTRICTIONS = ["male", "female", "mixed"] as const;
export type GenderRestriction = (typeof GENDER_RESTRICTIONS)[number];

export const BILLING_PERIODS = ["month", "semester", "session"] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export const ROOM_STATUSES = ["available", "occupied", "maintenance", "blocked"] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const MEDIA_OWNER_TYPES = ["property", "room_type", "room"] as const;
export type MediaOwnerType = (typeof MEDIA_OWNER_TYPES)[number];

export const MEDIA_KINDS = ["photo", "video", "panorama"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const UPLOAD_PURPOSES = ["id_document", "media", "lease_document"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

// ---------- Applications and bookings (milestone 3) ----------

export const WINDOW_STATUSES = ["draft", "open", "closed"] as const;
export type WindowStatus = (typeof WINDOW_STATUSES)[number];

export const APPLICATION_STATUSES = ["draft", "submitted", "under_review", "approved", "rejected", "withdrawn"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const OFFER_STATUSES = ["pending", "accepted", "declined", "expired"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const BOOKING_STATUSES = ["pending_payment", "confirmed", "checked_in", "checked_out", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Bookings that hold a bed. */
export const LIVE_BOOKING_STATUSES = ["pending_payment", "confirmed", "checked_in"] as const satisfies readonly BookingStatus[];

// ---------- Invoices and payments (milestone 4) ----------

export const INVOICE_STATUSES = ["unpaid", "partially_paid", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** `booking` is the deposit and reservation fee that confirm a booking; `rent` covers part of its tenancy. */
export const INVOICE_KINDS = ["booking", "rent"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const INVOICE_ITEM_KINDS = ["deposit", "reservation_fee", "rent"] as const;
export type InvoiceItemKind = (typeof INVOICE_ITEM_KINDS)[number];

/** Ways of paying at the housing office. */
/** How the office can be paid. */
export const OFFICE_PAYMENT_METHODS = ["cash", "bank_transfer", "card", "cheque"] as const;
/** `test` is a student's pretend online payment, until there's a gateway. */
export const PAYMENT_METHODS = [...OFFICE_PAYMENT_METHODS, "test"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// ---------- Repair requests ----------

export const REPAIR_CATEGORIES = ["electrical", "plumbing", "furniture", "appliance", "door_or_window", "internet", "pests", "other"] as const;
export type RepairCategory = (typeof REPAIR_CATEGORIES)[number];

export const REPAIR_PRIORITIES = ["low", "normal", "urgent"] as const;
export type RepairPriority = (typeof REPAIR_PRIORITIES)[number];

export const REPAIR_STATUSES = ["reported", "in_progress", "resolved", "cancelled"] as const;
export type RepairStatus = (typeof REPAIR_STATUSES)[number];

/** Requests the office still has to deal with. */
export const OPEN_REPAIR_STATUSES = ["reported", "in_progress"] as const satisfies readonly RepairStatus[];
