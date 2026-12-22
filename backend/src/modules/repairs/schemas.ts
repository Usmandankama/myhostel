import { t, type Static } from "elysia";
import { DateTime, Uuid, iso, isoOrNull, oneOf } from "../../lib/http";
import { REPAIR_CATEGORIES, REPAIR_PRIORITIES, REPAIR_STATUSES, type Repair } from "../../models";
import { StudentRefSchema, toStudentRef } from "../bookings/schemas";

// Response shapes for repair requests, and the function that builds them.

export const RepairCategorySchema = oneOf(REPAIR_CATEGORIES);
export const RepairPrioritySchema = oneOf(REPAIR_PRIORITIES);
export const RepairStatusSchema = oneOf(REPAIR_STATUSES);

const NamedRef = t.Object({ id: Uuid, name: t.String() });

export const RepairUpdateSchema = t.Object({
  id: Uuid,
  /** Who it's from, as the student sees it, such as "Technician". */
  postedAs: t.String(),
  /** The staff member or student who wrote it. Only staff see this; null for students. */
  author: t.Nullable(NamedRef),
  /** Empty when it only changed the status. */
  note: t.String(),
  /** The new status, if this update changed it. */
  status: t.Nullable(RepairStatusSchema),
  createdAt: DateTime,
});

export const RepairSchema = t.Object({
  id: Uuid,
  title: t.String(),
  description: t.String(),
  category: RepairCategorySchema,
  priority: RepairPrioritySchema,
  status: RepairStatusSchema,
  student: StudentRefSchema,
  bookingId: Uuid,
  room: t.Object({ id: Uuid, number: t.String(), block: NamedRef, property: NamedRef }),
  /** Newest first. */
  updates: t.Array(RepairUpdateSchema),
  /** When it was resolved or cancelled. */
  closedAt: t.Nullable(DateTime),
  createdAt: DateTime,
  updatedAt: DateTime,
});

/** Needs `booking` (student with `studentProfiles`, room with block and property) and `updates` (with `author`) loaded. */
export const toRepair = (r: Repair, viewer: "staff" | "student"): Static<typeof RepairSchema> => {
  const room = r.booking!.room!;
  const block = room.block!;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    priority: r.priority,
    status: r.status,
    student: toStudentRef(r.booking!.student!),
    bookingId: r.bookingId,
    room: {
      id: room.id,
      number: room.number,
      block: { id: block.id, name: block.name },
      property: { id: block.property!.id, name: block.property!.name },
    },
    updates: r.updates!.map((u) => ({
      id: u.id,
      postedAs: u.postedAs,
      author: viewer === "staff" && u.author ? { id: u.author.id, name: u.author.name } : null,
      note: u.note,
      status: u.status ?? null,
      createdAt: iso(u.createdAt),
    })),
    closedAt: isoOrNull(r.closedAt),
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
};
