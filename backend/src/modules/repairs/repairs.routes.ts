import { Elysia, t } from "elysia";
import { Op, type Includeable, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { IdParams, Uuid, dataOf, errorResponses, likePattern, listQuery, oneOf, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import { STAFF, STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Booking, Membership, Repair, RepairUpdate, Room, User, OPEN_REPAIR_STATUSES, type RepairStatus } from "../../models";
import { studentInclude } from "../bookings/rules";
import { assertManages, canManage, roomInclude } from "../properties/access";
import { RepairCategorySchema, RepairPrioritySchema, RepairSchema, RepairStatusSchema, toRepair } from "./schemas";

const HOUR = 60 * 60 * 1000;

const bookingInclude = (universityId: string): Includeable => ({
  model: Booking,
  as: "booking",
  required: true,
  include: [studentInclude(universityId), { model: Room, as: "room", required: true, include: roomInclude }],
});

/** A query of its own, so a request's updates don't multiply the rows a list counts and pages. */
const updatesInclude: Includeable = {
  model: RepairUpdate,
  as: "updates",
  separate: true,
  order: [["createdAt", "DESC"]],
  include: [{ model: User, as: "author", required: false, attributes: ["id", "name"] }],
};

async function load(universityId: string, id: string) {
  const repair = await Repair.findOne({ where: { id, universityId }, include: [bookingInclude(universityId), updatesInclude] });
  if (!repair) throw notFound("This repair request");
  return repair;
}

/** Locks a request for a change, with its booking and room loaded. */
async function lock(universityId: string, id: string, transaction: Transaction) {
  const repair = await Repair.findOne({ where: { id, universityId }, lock: transaction.LOCK.UPDATE, transaction });
  if (!repair) throw notFound("This repair request");
  const booking = (await Booking.findByPk(repair.bookingId, {
    include: [{ model: Room, as: "room", required: true, include: roomInclude }],
    transaction,
  }))!;
  return { repair, booking };
}

/** The property's managers, or the university's admins if it has none. */
async function whoToTell(universityId: string, propertyId: string, transaction: Transaction) {
  const staff = await Membership.findAll({
    where: { universityId, status: "active", role: { [Op.in]: [...STAFF] } },
    attributes: ["userId", "role", "propertyIds"],
    transaction,
  });
  const managers = staff.filter((m) => m.role === "property_manager" && m.propertyIds.includes(propertyId));
  return (managers.length ? managers : staff.filter((m) => m.role === "uni_admin")).map((m) => m.userId);
}

const closedAt = (status: RepairStatus) => ((OPEN_REPAIR_STATUSES as readonly RepairStatus[]).includes(status) ? null : new Date());

export const repairRoutes = new Elysia({ prefix: "/repairs", tags: ["Repairs"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      rateLimit(`repairs:${user.id}`, 20, HOUR);
      const id = await sequelize.transaction(async (transaction) => {
        const booking = await Booking.findOne({
          where: { universityId: university.id, studentId: user.id, status: "checked_in" },
          include: [{ model: Room, as: "room", required: true, include: roomInclude }],
          transaction,
        });
        if (!booking) throw conflict("NOT_CHECKED_IN", "You can report repairs once you've moved into your room.");
        const repair = await Repair.create(
          {
            universityId: university.id,
            bookingId: booking.id,
            title: body.title.trim(),
            description: body.description?.trim() ?? "",
            category: body.category,
            priority: body.priority ?? "normal",
          },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "repair.reported",
            entityType: "repair",
            entityId: repair.id,
            changes: { bookingId: booking.id, title: repair.title, category: repair.category, priority: repair.priority },
          },
          transaction,
        );
        const room = booking.room!;
        const property = room.block!.property!;
        for (const userId of await whoToTell(university.id, property.id, transaction)) {
          await notify(
            userId,
            university.id,
            {
              type: "repair.reported",
              title: `${repair.priority === "urgent" ? "Urgent repair" : "Repair"} reported in room ${room.number}`,
              body: `${repair.title} · ${property.name}`,
              link: `/staff/repairs?id=${repair.id}`,
            },
            transaction,
          );
        }
        return repair.id;
      });
      set.status = 201;
      return { data: toRepair(await load(university.id, id), "student") };
    },
    {
      member: STUDENT,
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 120, pattern: "\\S" }),
        category: RepairCategorySchema,
        /** `normal` when left out. */
        priority: t.Optional(RepairPrioritySchema),
        description: t.Optional(t.String({ maxLength: 2000 })),
      }),
      response: { 201: dataOf(RepairSchema) },
      detail: {
        summary: "Report something broken in your room",
        description:
          "For the room the student is checked into now; 409 NOT_CHECKED_IN without one. Tells the property's managers, or the admins if it has none. At most 20 an hour.",
      },
    },
  )

  .get(
    "/mine",
    async ({ user, university }) => {
      const repairs = await Repair.findAll({
        where: { universityId: university.id, "$booking.student_id$": user.id },
        include: [bookingInclude(university.id), updatesInclude],
        order: [["createdAt", "DESC"]],
      });
      return { data: repairs.map((r) => toRepair(r, "student")) };
    },
    {
      member: STUDENT,
      response: dataOf(t.Array(RepairSchema)),
      detail: { summary: "The signed-in student's repair requests and their updates, newest first" },
    },
  )

  .get(
    "",
    async ({ university, membership, query }) => {
      if (query.propertyId) assertManages(membership, query.propertyId);
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }];
      if (membership.role !== "uni_admin") and.push({ "$booking.room.block.property_id$": { [Op.in]: membership.propertyIds } });
      if (query.propertyId) and.push({ "$booking.room.block.property_id$": query.propertyId });
      if (query.status) and.push({ status: query.status });
      if (query.open) and.push({ status: { [Op.in]: [...OPEN_REPAIR_STATUSES] } });
      if (query.category) and.push({ category: query.category });
      if (query.priority) and.push({ priority: query.priority });
      if (query.q) {
        const like = { [Op.iLike]: likePattern(query.q) };
        and.push({ [Op.or]: [{ title: like }, { "$booking.student.name$": like }, { "$booking.room.number$": like }] });
      }
      const { rows, count } = await Repair.findAndCountAll({
        where: { [Op.and]: and },
        include: [bookingInclude(university.id), updatesInclude],
        order: parseSort(
          query.sort,
          { createdAt: "createdAt", updatedAt: "updatedAt" },
          // Alphabetical order happens to put urgent before normal before low
          query.open ? [["priority", "DESC"], ["createdAt", "ASC"]] : [["createdAt", "DESC"]],
        ),
        limit,
        offset,
        subQuery: false,
        distinct: true,
      });
      return { data: rows.map((r) => toRepair(r, "staff")), page: { page, pageSize, total: count } };
    },
    {
      member: STAFF,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        status: t.Optional(RepairStatusSchema),
        open: t.Optional(t.BooleanString({ description: "Only requests still to be dealt with: `reported` or `in_progress`." })),
        category: t.Optional(RepairCategorySchema),
        priority: t.Optional(RepairPrioritySchema),
        propertyId: t.Optional(Uuid),
      }),
      response: pageOf(RepairSchema),
      detail: {
        summary: "List repair requests",
        description:
          "Property managers see their properties' requests only (403 PROPERTY_NOT_ALLOWED for another `propertyId`). `q` searches the title, the student's name and the room number. " +
          "Newest first by default, or with `open=true` the most urgent and then the oldest; sort by `createdAt` or `updatedAt`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ user, university, membership, params }) => {
      const repair = await load(university.id, params.id);
      const booking = repair.booking!;
      const student = membership.role === "student";
      const allowed = student ? booking.studentId === user.id : canManage(membership, booking.room!.block!.propertyId);
      if (!allowed) throw notFound("This repair request");
      return { data: toRepair(repair, student ? "student" : "staff") };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(RepairSchema),
      detail: { summary: "One repair request with its updates", description: "The student who reported it, admins, and the property's managers." },
    },
  )

  .post(
    "/:id/updates",
    async ({ user, university, membership, meta, params, body, set }) => {
      await sequelize.transaction(async (transaction) => {
        const { repair, booking } = await lock(university.id, params.id, transaction);
        assertManages(membership, booking.room!.block!.propertyId);
        if (repair.status === "cancelled") throw conflict("REPAIR_CANCELLED", "The student cancelled this request.");

        const note = body.note?.trim() ?? "";
        const status = body.status && body.status !== repair.status ? body.status : null;
        const priority = body.priority && body.priority !== repair.priority ? body.priority : null;
        if (!note && !status && !priority) {
          throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { note: "Write a note, or change the status or priority." });
        }

        const changes: Record<string, unknown> = {
          ...(status && { status: [repair.status, status] }),
          ...(priority && { priority: [repair.priority, priority] }),
          ...(note && { note }),
        };
        await repair.update(
          { ...(status && { status, closedAt: closedAt(status) }), ...(priority && { priority }) },
          { transaction },
        );
        // The student isn't told about a change of priority alone
        if (note || status) {
          const postedAs = body.postedAs?.trim() || "Housing office";
          await RepairUpdate.create({ universityId: university.id, repairId: repair.id, authorId: user.id, postedAs, note, status }, { transaction });
          const title =
            status === "resolved" ? `Repair done: ${repair.title}`
            : status === "in_progress" ? `Repair in progress: ${repair.title}`
            : `Update on your repair: ${repair.title}`;
          await notify(booking.studentId, university.id, { type: "repair.updated", title, body: note, link: "/my-stay#repairs" }, transaction);
        }
        await audit({ user, university, meta }, { action: "repair.updated", entityType: "repair", entityId: repair.id, changes }, transaction);
      });
      set.status = 201;
      return { data: toRepair(await load(university.id, params.id), "staff") };
    },
    {
      member: STAFF,
      params: IdParams,
      body: t.Object({
        note: t.Optional(t.String({ maxLength: 2000, description: "Shown to the student." })),
        /** `in_progress` also reopens one that was resolved. */
        status: t.Optional(oneOf(["in_progress", "resolved"])),
        priority: t.Optional(RepairPrioritySchema),
        postedAs: t.Optional(t.String({ maxLength: 50, description: 'Who the student sees it\'s from, such as "Technician". "Housing office" when left out.' })),
      }),
      response: { 201: dataOf(RepairSchema) },
      detail: {
        summary: "Update a repair request",
        description:
          "Send a note, a new status, a new priority, or any of them together. The student is told about notes and status changes. Property managers only in their properties. 409 REPAIR_CANCELLED.",
      },
    },
  )

  .post(
    "/:id/cancel",
    async ({ user, university, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const { repair, booking } = await lock(university.id, params.id, transaction);
        if (booking.studentId !== user.id) throw notFound("This repair request");
        if (closedAt(repair.status)) throw conflict("REPAIR_CLOSED", `This request is already ${repair.status}.`);
        const before = repair.status;
        await repair.update({ status: "cancelled", closedAt: new Date() }, { transaction });
        await RepairUpdate.create(
          { universityId: university.id, repairId: repair.id, authorId: user.id, postedAs: "Student", status: "cancelled" },
          { transaction },
        );
        await audit(
          { user, university, meta },
          { action: "repair.cancelled", entityType: "repair", entityId: repair.id, changes: { status: [before, "cancelled"] } },
          transaction,
        );
      });
      return { data: toRepair(await load(university.id, params.id), "student") };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: dataOf(RepairSchema),
      detail: { summary: "Cancel your repair request", description: "When it's no longer needed. 409 REPAIR_CLOSED once it's resolved or cancelled." },
    },
  );
