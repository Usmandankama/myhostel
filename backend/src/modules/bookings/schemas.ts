import { t, type Static } from "elysia";
import { DateOnly, DateTime, Uuid, iso, isoOrNull, oneOf } from "../../lib/http";
import {
  APPLICATION_STATUSES,
  BOOKING_STATUSES,
  GENDERS,
  OFFER_STATUSES,
  WINDOW_STATUSES,
  type Application,
  type ApplicationWindow,
  type Booking,
  type Offer,
  type User,
} from "../../models";
import { RoomSchema, toRoom } from "../properties/schemas";

// Response shapes for the Applications and bookings milestone, and the functions that build them.

export const WindowStatusSchema = oneOf(WINDOW_STATUSES);
export const ApplicationStatusSchema = oneOf(APPLICATION_STATUSES);
export const OfferStatusSchema = oneOf(OFFER_STATUSES);
export const BookingStatusSchema = oneOf(BOOKING_STATUSES);

const PersonRef = t.Object({ id: Uuid, name: t.String() });

/** A student as staff see them next to an application or booking. */
export const StudentRefSchema = t.Object({
  id: Uuid,
  name: t.String(),
  email: t.String(),
  /** Null until the student fills in their profile. */
  matricNumber: t.Nullable(t.String()),
  gender: t.Nullable(oneOf(GENDERS)),
  /** The housing office has confirmed their enrolment. */
  verified: t.Boolean(),
});

/** Needs `studentProfiles` loaded for the current university (zero or one row). */
export const toStudentRef = (u: User): Static<typeof StudentRefSchema> => {
  const profile = u.studentProfiles?.[0];
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    matricNumber: profile?.matricNumber ?? null,
    gender: profile?.gender ?? null,
    verified: !!profile?.verifiedAt,
  };
};

// ---------- Application windows ----------

export const WindowSchema = t.Object({
  id: Uuid,
  name: t.String(),
  opensAt: DateTime,
  closesAt: DateTime,
  /** Bookings from this window start on this date. */
  tenancyStart: DateOnly,
  tenancyEnd: DateOnly,
  /** How long a student has to accept an offer. */
  offerExpiryHours: t.Integer(),
  depositSen: t.Integer(),
  reservationFeeSen: t.Integer(),
  status: WindowStatusSchema,
  /** Open, and now is between `opensAt` and `closesAt`: students can apply and submit. */
  acceptingApplications: t.Boolean(),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toWindow = (w: ApplicationWindow): Static<typeof WindowSchema> => ({
  id: w.id,
  name: w.name,
  opensAt: iso(w.opensAt),
  closesAt: iso(w.closesAt),
  tenancyStart: w.tenancyStart,
  tenancyEnd: w.tenancyEnd,
  offerExpiryHours: w.offerExpiryHours,
  depositSen: w.depositSen,
  reservationFeeSen: w.reservationFeeSen,
  status: w.status,
  acceptingApplications: w.isAccepting(),
  createdAt: iso(w.createdAt),
  updatedAt: iso(w.updatedAt),
});

const WindowRef = t.Object({ id: Uuid, name: t.String(), tenancyStart: DateOnly, tenancyEnd: DateOnly });
const toWindowRef = (w: ApplicationWindow) => ({ id: w.id, name: w.name, tenancyStart: w.tenancyStart, tenancyEnd: w.tenancyEnd });

// ---------- Applications ----------

export const PreferenceInput = t.Object({ propertyId: Uuid, roomTypeId: Uuid });

export const PreferenceSchema = t.Object({
  /** 1 is the first choice. */
  rank: t.Integer(),
  property: PersonRef,
  roomType: PersonRef,
});

/** Names of the properties and room types that preferences point at. */
export interface PreferenceNames {
  properties: Map<string, string>;
  roomTypes: Map<string, string>;
}

export const ApplicationSchema = t.Object({
  id: Uuid,
  window: WindowRef,
  student: StudentRefSchema,
  status: ApplicationStatusSchema,
  preferences: t.Array(PreferenceSchema),
  submittedAt: t.Nullable(DateTime),
  reviewer: t.Nullable(PersonRef),
  reviewNote: t.Nullable(t.String()),
  reviewedAt: t.Nullable(DateTime),
  createdAt: DateTime,
  updatedAt: DateTime,
});

/** Needs `window`, `student` (with `studentProfiles`) and `reviewer` loaded. */
export const toApplication = (a: Application, names: PreferenceNames): Static<typeof ApplicationSchema> => ({
  id: a.id,
  window: toWindowRef(a.window!),
  student: toStudentRef(a.student!),
  status: a.status,
  preferences: a.preferences.map((p, i) => ({
    rank: i + 1,
    property: { id: p.propertyId, name: names.properties.get(p.propertyId) ?? "" },
    roomType: { id: p.roomTypeId, name: names.roomTypes.get(p.roomTypeId) ?? "" },
  })),
  submittedAt: isoOrNull(a.submittedAt),
  reviewer: a.reviewer ? { id: a.reviewer.id, name: a.reviewer.name } : null,
  reviewNote: a.reviewNote ?? null,
  reviewedAt: isoOrNull(a.reviewedAt),
  createdAt: iso(a.createdAt),
  updatedAt: iso(a.updatedAt),
});

// ---------- Offers ----------

export const OfferSchema = t.Object({
  id: Uuid,
  applicationId: Uuid,
  /** A pending offer past `expiresAt` shows as expired. */
  status: OfferStatusSchema,
  expiresAt: DateTime,
  respondedAt: t.Nullable(DateTime),
  room: RoomSchema,
  window: t.Composite([WindowRef, t.Object({ depositSen: t.Integer(), reservationFeeSen: t.Integer() })]),
  student: PersonRef,
  /** Set once the offer is accepted. */
  bookingId: t.Nullable(Uuid),
  createdAt: DateTime,
});

/** Needs `room` (block, property, room type), `application` (window, student) and `booking` loaded. */
export const toOffer = (o: Offer): Static<typeof OfferSchema> => {
  const application = o.application!;
  const w = application.window!;
  return {
    id: o.id,
    applicationId: application.id,
    status: o.effectiveStatus(),
    expiresAt: iso(o.expiresAt),
    respondedAt: isoOrNull(o.respondedAt),
    room: toRoom(o.room!),
    window: { ...toWindowRef(w), depositSen: w.depositSen, reservationFeeSen: w.reservationFeeSen },
    student: { id: application.student!.id, name: application.student!.name },
    bookingId: o.booking?.id ?? null,
    createdAt: iso(o.createdAt),
  };
};

export const ApplicationDetailSchema = t.Composite([
  ApplicationSchema,
  t.Object({
    /** Every room offered on this application, newest first. */
    offers: t.Array(OfferSchema),
  }),
]);

/** A room that can be offered on an application. */
export const RoomOptionSchema = t.Object({
  room: RoomSchema,
  /** Beds left for the window's tenancy, after live bookings and pending offers. */
  freeBeds: t.Integer(),
  /** Which of the student's choices it matches; null if none. */
  preferenceRank: t.Nullable(t.Integer()),
});

// ---------- Bookings ----------

export const BookingSchema = t.Object({
  id: Uuid,
  offerId: Uuid,
  status: BookingStatusSchema,
  startDate: DateOnly,
  endDate: DateOnly,
  student: StudentRefSchema,
  room: RoomSchema,
  window: t.Object({ id: Uuid, name: t.String() }),
  confirmedAt: t.Nullable(DateTime),
  checkedInAt: t.Nullable(DateTime),
  checkedOutAt: t.Nullable(DateTime),
  cancelledAt: t.Nullable(DateTime),
  cancelReason: t.Nullable(t.String()),
  createdAt: DateTime,
  updatedAt: DateTime,
});

/** Needs `student` (with `studentProfiles`), `room` (block, property, room type) and `offer.application.window` loaded. */
export const toBooking = (b: Booking): Static<typeof BookingSchema> => {
  const w = b.offer!.application!.window!;
  return {
    id: b.id,
    offerId: b.offerId,
    status: b.status,
    startDate: b.startDate,
    endDate: b.endDate,
    student: toStudentRef(b.student!),
    room: toRoom(b.room!),
    window: { id: w.id, name: w.name },
    confirmedAt: isoOrNull(b.confirmedAt),
    checkedInAt: isoOrNull(b.checkedInAt),
    checkedOutAt: isoOrNull(b.checkedOutAt),
    cancelledAt: isoOrNull(b.cancelledAt),
    cancelReason: b.cancelReason ?? null,
    createdAt: iso(b.createdAt),
    updatedAt: iso(b.updatedAt),
  };
};
