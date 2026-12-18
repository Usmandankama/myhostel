import { Elysia, t } from "elysia";
import { Op, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { IdParams, Uuid, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { ADMIN, STAFF, STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Block, Booking, Room, type BookingStatus, type Membership } from "../../models";
import { assertManages, canManage } from "../properties/access";
import { bookingInclude } from "./rules";
import { BookingSchema, BookingStatusSchema, toBooking } from "./schemas";

async function load(universityId: string, id: string, transaction?: Transaction) {
  const booking = await Booking.findOne({ where: { id, universityId }, include: bookingInclude(universityId), transaction });
  if (!booking) throw notFound("This booking");
  return booking;
}

/** Locks a booking for a status change and returns it with its room's property id. */
async function lock(universityId: string, id: string, transaction: Transaction) {
  const booking = await Booking.findOne({ where: { id, universityId }, lock: transaction.LOCK.UPDATE, transaction });
  if (!booking) throw notFound("This booking");
  const room = (await Room.findByPk(booking.roomId, { lock: transaction.LOCK.UPDATE, transaction }))!;
  const block = (await Block.findByPk(room.blockId, { attributes: ["propertyId"], transaction }))!;
  return { booking, room, propertyId: block.propertyId };
}

/** Property managers only see bookings in their properties. */
const scopeFor = (membership: Membership): WhereOptions =>
  membership.role === "uni_admin" ? {} : { "$room.block.property_id$": { [Op.in]: membership.propertyIds } };

const notIn = (booking: Booking, statuses: BookingStatus[], code: string, message: string) => {
  if (!statuses.includes(booking.status)) throw conflict(code, message);
};

const WHY: Record<BookingStatus, string> = {
  pending_payment: "is waiting for payment",
  confirmed: "is confirmed but not checked in",
  checked_in: "is checked in",
  checked_out: "is already checked out",
  cancelled: "was cancelled",
};
const why = (booking: Booking) => WHY[booking.status as BookingStatus];

export const bookingRoutes = new Elysia({ prefix: "/bookings", tags: ["Bookings"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "/mine",
    async ({ user, university }) => {
      const bookings = await Booking.findAll({
        where: { universityId: university.id, studentId: user.id },
        include: bookingInclude(university.id),
        order: [["startDate", "DESC"]],
      });
      return { data: bookings.map(toBooking) };
    },
    {
      member: STUDENT,
      response: dataOf(t.Array(BookingSchema)),
      detail: { summary: "The signed-in student's bookings, latest tenancy first" },
    },
  )

  .get(
    "",
    async ({ university, membership, query }) => {
      if (query.propertyId) assertManages(membership, query.propertyId);
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }, scopeFor(membership)];
      if (query.status) and.push({ status: query.status });
      if (query.propertyId) and.push({ "$room.block.property_id$": query.propertyId });
      if (query.roomId) and.push({ roomId: query.roomId });
      if (query.windowId) and.push({ "$offer.application.window_id$": query.windowId });
      if (query.studentId) and.push({ studentId: query.studentId });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({
          [Op.or]: [
            { "$student.name$": { [Op.iLike]: like } },
            { "$student.email$": { [Op.iLike]: like } },
            { "$student.studentProfiles.matric_number$": { [Op.iLike]: like } },
            { "$room.number$": { [Op.iLike]: like } },
          ],
        });
      }
      const { rows, count } = await Booking.findAndCountAll({
        where: { [Op.and]: and },
        include: bookingInclude(university.id),
        order: parseSort(
          query.sort,
          { startDate: "startDate", createdAt: "createdAt", status: "status", name: ["student", "name"] },
          [
            ["startDate", "DESC"],
            ["createdAt", "DESC"],
          ],
        ),
        limit,
        offset,
        subQuery: false,
        distinct: true,
      });
      return { data: rows.map(toBooking), page: { page, pageSize, total: count } };
    },
    {
      member: STAFF,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        status: t.Optional(BookingStatusSchema),
        propertyId: t.Optional(Uuid),
        roomId: t.Optional(Uuid),
        windowId: t.Optional(Uuid),
        studentId: t.Optional(Uuid),
      }),
      response: pageOf(BookingSchema),
      detail: {
        summary: "List bookings",
        description:
          "Property managers see their properties' bookings only (403 PROPERTY_NOT_ALLOWED for another `propertyId`). " +
          "`q` searches the student's name, email and matric number, and the room number. Latest tenancy first by default; sort by `startDate`, `createdAt`, `status` or `name`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ user, university, membership, params }) => {
      const booking = await load(university.id, params.id);
      const allowed =
        membership.role === "student" ? booking.studentId === user.id : canManage(membership, booking.room!.block!.propertyId);
      if (!allowed) throw notFound("This booking");
      return { data: toBooking(booking) };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(BookingSchema),
      detail: { summary: "One booking", description: "The student it belongs to, admins, and the property's managers." },
    },
  )

  .post(
    "/:id/confirm",
    async ({ user, university, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const { booking } = await lock(university.id, params.id, transaction);
        notIn(booking, ["pending_payment"], "BOOKING_NOT_PENDING_PAYMENT", `This booking ${why(booking)}.`);
        await booking.update({ status: "confirmed", confirmedAt: new Date() }, { transaction });
        await audit(
          { user, university, meta },
          { action: "booking.confirmed", entityType: "booking", entityId: booking.id, changes: { status: ["pending_payment", "confirmed"] } },
          transaction,
        );
        await notify(
          booking.studentId,
          university.id,
          { type: "booking.confirmed", title: "Your booking is confirmed", link: `/bookings/${booking.id}` },
          transaction,
        );
      });
      return { data: toBooking(await load(university.id, params.id)) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(BookingSchema),
      detail: {
        summary: "Confirm a booking without online payment",
        description:
          "For payments taken at the office, or bookings with nothing to pay. Online payments (milestone 4) confirm bookings by themselves. 409 BOOKING_NOT_PENDING_PAYMENT.",
      },
    },
  )

  .post(
    "/:id/cancel",
    async ({ user, university, meta, params, body }) => {
      await sequelize.transaction(async (transaction) => {
        const { booking } = await lock(university.id, params.id, transaction);
        if (booking.status === "checked_in") {
          throw conflict("BOOKING_CHECKED_IN", "The student is living in the room. Check them out instead.");
        }
        notIn(booking, ["pending_payment", "confirmed"], "BOOKING_CLOSED", `This booking ${why(booking)}.`);
        const before = booking.status;
        const reason = body.reason.trim();
        await booking.update({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason }, { transaction });
        await audit(
          { user, university, meta },
          {
            action: "booking.cancelled",
            entityType: "booking",
            entityId: booking.id,
            changes: { status: [before, "cancelled"], cancelReason: reason },
          },
          transaction,
        );
        await notify(
          booking.studentId,
          university.id,
          { type: "booking.cancelled", title: "Your booking was cancelled", body: reason, link: `/bookings/${booking.id}` },
          transaction,
        );
      });
      return { data: toBooking(await load(university.id, params.id)) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ reason: t.String({ minLength: 1, maxLength: 1000, pattern: "\\S", description: "Shown to the student." }) }),
      response: dataOf(BookingSchema),
      detail: {
        summary: "Cancel a booking, with a reason",
        description:
          "Before check-in only: 409 BOOKING_CHECKED_IN once the student has moved in (check them out instead), BOOKING_CLOSED if it's already over. The bed is free again at once.",
      },
    },
  )

  .post(
    "/:id/check-in",
    async ({ user, university, membership, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const { booking, room, propertyId } = await lock(university.id, params.id, transaction);
        assertManages(membership, propertyId);
        notIn(booking, ["confirmed"], "BOOKING_NOT_CONFIRMED", `This booking ${why(booking)}, so the student can't check in.`);
        await booking.update({ status: "checked_in", checkedInAt: new Date() }, { transaction });
        const changes: Record<string, unknown> = { status: ["confirmed", "checked_in"] };
        if (room.status === "available") {
          await room.update({ status: "occupied" }, { transaction });
          changes.roomStatus = ["available", "occupied"];
        }
        await audit({ user, university, meta }, { action: "booking.checked_in", entityType: "booking", entityId: booking.id, changes }, transaction);
      });
      return { data: toBooking(await load(university.id, params.id)) };
    },
    {
      member: STAFF,
      params: IdParams,
      response: dataOf(BookingSchema),
      detail: {
        summary: "Check a student in",
        description:
          "Confirmed bookings only (409 BOOKING_NOT_CONFIRMED). An `available` room becomes `occupied`. Property managers only in their properties.",
      },
    },
  )

  .post(
    "/:id/check-out",
    async ({ user, university, membership, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const { booking, room, propertyId } = await lock(university.id, params.id, transaction);
        assertManages(membership, propertyId);
        notIn(booking, ["checked_in"], "BOOKING_NOT_CHECKED_IN", `This booking ${why(booking)}, so there's nothing to check out.`);
        await booking.update({ status: "checked_out", checkedOutAt: new Date() }, { transaction });
        const changes: Record<string, unknown> = { status: ["checked_in", "checked_out"] };
        const stillLiving = await Booking.count({ where: { roomId: room.id, status: "checked_in" }, transaction });
        if (!stillLiving && room.status === "occupied") {
          await room.update({ status: "available" }, { transaction });
          changes.roomStatus = ["occupied", "available"];
        }
        await audit({ user, university, meta }, { action: "booking.checked_out", entityType: "booking", entityId: booking.id, changes }, transaction);
      });
      return { data: toBooking(await load(university.id, params.id)) };
    },
    {
      member: STAFF,
      params: IdParams,
      response: dataOf(BookingSchema),
      detail: {
        summary: "Check a student out",
        description:
          "Checked-in bookings only (409 BOOKING_NOT_CHECKED_IN). When nobody else is checked into the room, an `occupied` room becomes `available` again. Property managers only in their properties.",
      },
    },
  );
