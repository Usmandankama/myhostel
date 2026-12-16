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
