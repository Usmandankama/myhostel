import { Op, QueryTypes, type Includeable, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { badRequest, conflict, notFound } from "../../lib/errors";
import {
  Application,
  ApplicationWindow,
  Booking,
  Invoice,
  Offer,
  Property,
  Room,
  RoomType,
  StudentProfile,
  User,
  LIVE_BOOKING_STATUSES,
  type Gender,
  type Preference,
} from "../../models";
import { roomInclude } from "../properties/access";
import type { PreferenceNames } from "./schemas";

// Who may have which room, and the lookups the application, offer and booking routes share.
//
// A room holds as many students as its room type's capacity. Each live booking (pending payment,
// confirmed or checked in) and each pending offer that hasn't expired holds one bed, if its dates
// overlap the tenancy being offered. Rooms in maintenance or blocked can't be offered at all.

/** Beds held in room `r.id` for a tenancy from :start to :end, not counting offer :exceptOfferId. */
const HOLDS_SQL = `(
  (SELECT COUNT(*) FROM bookings bk
     WHERE bk.room_id = r.id AND bk.status IN (${LIVE_BOOKING_STATUSES.map((s) => `'${s}'`).join(", ")})
       AND bk.start_date < :end AND bk.end_date > :start)
  + (SELECT COUNT(*) FROM offers o
       JOIN applications a ON a.id = o.application_id
       JOIN application_windows w ON w.id = a.window_id
     WHERE o.room_id = r.id AND o.status = 'pending' AND o.expires_at > now()
       AND w.tenancy_start < :end AND w.tenancy_end > :start
       AND o.id IS DISTINCT FROM CAST(:exceptOfferId AS uuid))
)`;

/** A leased property must have one head lease covering the whole tenancy. */
const LEASE_COVERS_SQL = `(
  p.ownership_type = 'owned'
  OR EXISTS (SELECT 1 FROM head_leases hl WHERE hl.property_id = p.id AND hl.start_date <= :start AND hl.end_date >= :end)
)`;

export interface Tenancy {
  start: string;
  end: string;
}

export const tenancyOf = (w: ApplicationWindow): Tenancy => ({ start: w.tenancyStart, end: w.tenancyEnd });

/** Marks pending offers past their expiry as expired. Cheap; run it before reading or changing offers. */
export async function expireOffers(universityId: string, transaction?: Transaction) {
  await sequelize.query(
    `UPDATE offers SET status = 'expired', updated_at = now()
      WHERE university_id = :universityId AND status = 'pending' AND expires_at <= now()`,
    { replacements: { universityId }, transaction },
  );
}

/** Locks a room so bed counts on it can't change until the transaction ends. */
export async function lockRoom(universityId: string, id: string, transaction: Transaction) {
  const room = await Room.findOne({ where: { id, universityId }, lock: transaction.LOCK.UPDATE, transaction });
  if (!room) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { roomId: "No such room in this university." });
  }
  return room;
}

/**
 * Checks one room can be given to a student for a tenancy, and throws 409 with the reason if not.
 * Lock the room first (`lockRoom`) so the bed count holds until the transaction commits.
 */
export async function assertRoomCanBeGiven(
  roomId: string,
  gender: Gender | null,
  tenancy: Tenancy,
  transaction: Transaction,
  exceptOfferId: string | null = null,
) {
  const [row] = await sequelize.query<{
    room_status: string;
    property_status: string;
    gender_restriction: string;
    lease_ok: boolean;
    capacity: number;
    holds: string;
  }>(
    `SELECT r.status AS room_status, p.status AS property_status, b.gender_restriction,
            ${LEASE_COVERS_SQL} AS lease_ok, rt.capacity, ${HOLDS_SQL} AS holds
       FROM rooms r
       JOIN blocks b ON b.id = r.block_id
       JOIN properties p ON p.id = b.property_id
       JOIN room_types rt ON rt.id = r.room_type_id
      WHERE r.id = :roomId`,
    { replacements: { roomId, ...tenancy, exceptOfferId }, type: QueryTypes.SELECT, transaction },
  );
  if (!row) throw notFound("This room");

  if (row.property_status !== "active" || !["available", "occupied"].includes(row.room_status)) {
    throw conflict("ROOM_UNAVAILABLE", "This room isn't open for bookings right now.");
  }
  if (row.gender_restriction !== "mixed" && row.gender_restriction !== gender) {
    throw conflict("GENDER_MISMATCH", `This room is in a ${row.gender_restriction}-only block.`);
  }
  if (!row.lease_ok) {
    throw conflict(
      "LEASE_ENDS_TOO_SOON",
      `The university's lease on this property doesn't cover the whole tenancy (${tenancy.start} to ${tenancy.end}).`,
    );
  }
  if (Number(row.holds) >= row.capacity) {
    throw conflict("ROOM_UNAVAILABLE", "This room has no free bed for these dates.");
  }
}

/**
 * Rooms that could be offered to a student for a tenancy, best match first: rooms matching their
 * preferences in rank order, then (with `all`) every other room that fits. At most 100.
 */
export async function roomOptions(
  universityId: string,
  opts: { gender: Gender | null; tenancy: Tenancy; preferences: Preference[]; all: boolean; propertyId?: string },
) {
  const rows = await sequelize.query<{ id: string; free_beds: string; rank: string | null }>(
    `WITH prefs AS (
       SELECT (p->>'propertyId')::uuid AS property_id, (p->>'roomTypeId')::uuid AS room_type_id, ord AS rank
         FROM jsonb_array_elements(CAST(:prefs AS jsonb)) WITH ORDINALITY AS t(p, ord)
     )
     SELECT r.id, rt.capacity - h.holds AS free_beds, prefs.rank
       FROM rooms r
       JOIN blocks b ON b.id = r.block_id
       JOIN properties p ON p.id = b.property_id
       JOIN room_types rt ON rt.id = r.room_type_id
       LEFT JOIN prefs ON prefs.property_id = b.property_id AND prefs.room_type_id = r.room_type_id
       CROSS JOIN LATERAL (SELECT ${HOLDS_SQL} AS holds) h
      WHERE r.university_id = :universityId
        AND p.status = 'active'
        AND r.status IN ('available', 'occupied')
        AND b.gender_restriction IN ('mixed', :gender)
        AND ${LEASE_COVERS_SQL}
        AND rt.capacity > h.holds
        AND (:all OR prefs.rank IS NOT NULL)
        AND (CAST(:propertyId AS uuid) IS NULL OR p.id = CAST(:propertyId AS uuid))
      ORDER BY prefs.rank NULLS LAST, p.name, b.name, r.floor, r.number
      LIMIT 100`,
    {
      replacements: {
        universityId,
        prefs: JSON.stringify(opts.preferences),
        // No profile: only mixed blocks
        gender: opts.gender ?? "mixed",
        all: opts.all,
        propertyId: opts.propertyId ?? null,
        exceptOfferId: null,
        ...opts.tenancy,
      },
      type: QueryTypes.SELECT,
    },
  );
  if (!rows.length) return [];
  const rooms = await Room.findAll({ where: { id: { [Op.in]: rows.map((r) => r.id) } }, include: roomInclude });
  const byId = new Map(rooms.map((r) => [r.id, r]));
  return rows.map((r) => ({ room: byId.get(r.id)!, freeBeds: Number(r.free_beds), preferenceRank: r.rank === null ? null : Number(r.rank) }));
}

/** Checks a student's ranked choices: real, active properties, and room types offered there. */
export async function assertPreferences(universityId: string, preferences: Preference[], transaction?: Transaction) {
  const seen = new Set<string>();
  for (const [i, p] of preferences.entries()) {
    const key = `${p.propertyId}/${p.roomTypeId}`;
    if (seen.has(key)) {
      throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { [`preferences.${i}`]: "This choice is already in the list." });
    }
    seen.add(key);
  }
  if (!preferences.length) return;
  const offered = await sequelize.query<{ property_id: string; room_type_id: string }>(
    `SELECT DISTINCT b.property_id, r.room_type_id
       FROM rooms r
       JOIN blocks b ON b.id = r.block_id
       JOIN properties p ON p.id = b.property_id
      WHERE p.university_id = :universityId AND p.status = 'active' AND r.status <> 'blocked'
        AND b.property_id IN (:propertyIds)`,
    { replacements: { universityId, propertyIds: [...new Set(preferences.map((p) => p.propertyId))] }, type: QueryTypes.SELECT, transaction },
  );
  const ok = new Set(offered.map((o) => `${o.property_id}/${o.room_type_id}`));
  for (const [i, p] of preferences.entries()) {
    if (!ok.has(`${p.propertyId}/${p.roomTypeId}`)) {
      throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
        [`preferences.${i}`]: "This property doesn't offer this room type, or isn't taking students.",
      });
    }
  }
}

/** Looks up the names shown with preferences, for many applications at once. */
export async function preferenceNames(applications: Application[]): Promise<PreferenceNames> {
  const propertyIds = new Set<string>();
  const roomTypeIds = new Set<string>();
  for (const a of applications) {
    for (const p of a.preferences) {
      propertyIds.add(p.propertyId);
      roomTypeIds.add(p.roomTypeId);
    }
  }
  const [properties, roomTypes] = await Promise.all([
    propertyIds.size ? Property.findAll({ where: { id: { [Op.in]: [...propertyIds] } }, attributes: ["id", "name"] }) : [],
    roomTypeIds.size ? RoomType.findAll({ where: { id: { [Op.in]: [...roomTypeIds] } }, attributes: ["id", "name"] }) : [],
  ]);
  return {
    properties: new Map(properties.map((p) => [p.id, p.name])),
    roomTypes: new Map(roomTypes.map((rt) => [rt.id, rt.name])),
  };
}

/** The student's profile in this university, if any. */
export const studentProfile = (universityId: string, userId: string, transaction?: Transaction) =>
  StudentProfile.findOne({ where: { universityId, userId }, transaction });

// ---------- Includes ----------

/** A user with their profile in this university. */
export const studentInclude = (universityId: string, as = "student"): Includeable => ({
  model: User,
  as,
  required: true,
  attributes: ["id", "name", "email"],
  include: [{ model: StudentProfile, as: "studentProfiles", required: false, where: { universityId } }],
});

export const applicationInclude = (universityId: string): Includeable[] => [
  { model: ApplicationWindow, as: "window", required: true },
  studentInclude(universityId),
  { model: User, as: "reviewer", required: false, attributes: ["id", "name"] },
];

export const offerInclude: Includeable[] = [
  { model: Room, as: "room", required: true, include: roomInclude },
  {
    model: Application,
    as: "application",
    required: true,
    include: [
      { model: ApplicationWindow, as: "window", required: true },
      { model: User, as: "student", required: true, attributes: ["id", "name"] },
    ],
  },
  { model: Booking, as: "booking", required: false, attributes: ["id"] },
];

export const bookingInclude = (universityId: string): Includeable[] => [
  studentInclude(universityId),
  { model: Room, as: "room", required: true, include: roomInclude },
  { model: Invoice, as: "invoice", required: false },
  {
    model: Offer,
    as: "offer",
    required: true,
    attributes: ["id"],
    include: [
      {
        model: Application,
        as: "application",
        required: true,
        attributes: ["id"],
        include: [{ model: ApplicationWindow, as: "window", required: true, attributes: ["id", "name"] }],
      },
    ],
  },
];
