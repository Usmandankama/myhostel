import { Op, QueryTypes, UniqueConstraintError, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { badRequest, forbidden, notFound } from "../../lib/errors";
import { Block, Media, MediaLink, Membership, Property, RoomType, User, STAFF_ROLES, type MediaOwnerType } from "../../models";
import { toMedia } from "./schemas";

// Lookups and access rules shared by the property, block, room and media routes.

/** Admins manage every property; property managers only those in their `propertyIds`. */
export function canManage(membership: Membership, propertyId: string) {
  return membership.role === "uni_admin" || membership.propertyIds.includes(propertyId);
}

export function assertManages(membership: Membership, propertyId: string) {
  if (!canManage(membership, propertyId)) {
    throw forbidden("You don't manage this property.", "PROPERTY_NOT_ALLOWED");
  }
}

/** A property of this university. Students only see active ones; anything else is "not found". */
export async function findProperty(universityId: string, id: string, membership?: Membership, transaction?: Transaction) {
  const property = await Property.findOne({
    where: {
      id,
      universityId,
      ...(membership?.role === "student" && { status: "active" }),
    },
    include: [{ model: User, as: "manager", attributes: ["id", "name"] }],
    transaction,
  });
  if (!property) throw notFound("This property");
  return property;
}

export const roomInclude = [
  {
    model: Block,
    as: "block",
    required: true,
    include: [{ model: Property, as: "property", required: true, attributes: ["id", "name"] }],
  },
  { model: RoomType, as: "roomType", required: true },
];

/** Media of several owners of one type, ordered for display. */
export async function mediaByOwner(ownerType: MediaOwnerType, ownerIds: string[]) {
  const byOwner = new Map<string, Media[]>();
  if (!ownerIds.length) return byOwner;
  const rows = await Media.findAll({
    where: { ownerType, ownerId: { [Op.in]: ownerIds } },
    include: [{ model: MediaLink, as: "links" }],
    order: [
      ["sortOrder", "ASC"],
      ["createdAt", "ASC"],
    ],
  });
  for (const m of rows) byOwner.set(m.ownerId, [...(byOwner.get(m.ownerId) ?? []), m]);
  return byOwner;
}

/** Number of rooms per block or per room type. */
export async function roomCounts(by: "blockId" | "roomTypeId", ids: string[]) {
  const counts = new Map<string, number>();
  if (!ids.length) return counts;
  const column = by === "blockId" ? "block_id" : "room_type_id";
  const rows = await sequelize.query<{ id: string; count: string }>(
    `SELECT ${column} AS id, COUNT(*) AS count FROM rooms WHERE ${column} IN (:ids) GROUP BY ${column}`,
    { replacements: { ids }, type: QueryTypes.SELECT },
  );
  for (const row of rows) counts.set(row.id, Number(row.count));
  return counts;
}

/** Room types with rooms in a property, with their price range there and 360° photos. Blocked rooms don't count. */
export async function offeredRoomTypes(propertyId: string) {
  const rows = await sequelize.query<{
    id: string;
    name: string;
    capacity: number;
    billing_period: string;
    price_from: number;
    price_to: number;
    rooms: string;
    available: string;
  }>(
    `SELECT rt.id, rt.name, rt.capacity, rt.billing_period,
            MIN(COALESCE(r.price_override_sen, rt.base_price_sen)) AS price_from,
            MAX(COALESCE(r.price_override_sen, rt.base_price_sen)) AS price_to,
            COUNT(*) AS rooms,
            COUNT(*) FILTER (WHERE r.status = 'available') AS available
       FROM rooms r
       JOIN blocks b ON b.id = r.block_id
       JOIN room_types rt ON rt.id = r.room_type_id
      WHERE b.property_id = :propertyId AND r.status <> 'blocked'
      GROUP BY rt.id
      ORDER BY rt.name`,
    { replacements: { propertyId }, type: QueryTypes.SELECT },
  );
  const media = await mediaByOwner("room_type", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    capacity: r.capacity,
    billingPeriod: r.billing_period as RoomType["billingPeriod"],
    priceFromSen: Number(r.price_from),
    priceToSen: Number(r.price_to),
    rooms: Number(r.rooms),
    availableRooms: Number(r.available),
    panoramas: (media.get(r.id) ?? []).filter((m) => m.kind === "panorama").map(toMedia),
  }));
}

/** The active staff membership of a user named as a property's manager. */
export async function findManagerMembership(universityId: string, userId: string, transaction?: Transaction) {
  const membership = await Membership.findOne({
    where: { universityId, userId, status: "active", role: { [Op.in]: [...STAFF_ROLES] } },
    transaction,
  });
  if (!membership) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
      managerId: "Choose an active staff member of this university.",
    });
  }
  return membership;
}

/**
 * Turns a unique-index violation into a 400 on `field`. Run the write inside it:
 *   await uniqueField("name", "Another property already has this name.", () => Property.create(...))
 */
export async function uniqueField<T>(field: string, message: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { [field]: message });
    }
    throw err;
  }
}

/** Checks property ids belong to the university; for staff `propertyIds`. */
export async function assertPropertiesExist(universityId: string, ids: string[], field = "propertyIds", transaction?: Transaction) {
  if (!ids.length) return;
  const found = await Property.count({ where: { universityId, id: { [Op.in]: ids } }, transaction });
  if (found !== new Set(ids).size) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
      [field]: "One or more of these properties don't exist in this university.",
    });
  }
}
