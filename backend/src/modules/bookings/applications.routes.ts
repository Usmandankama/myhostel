import { Elysia, t } from "elysia";
import { Op, UniqueConstraintError, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { IdParams, Uuid, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { ADMIN, STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Application, ApplicationWindow, Booking, Offer, LIVE_BOOKING_STATUSES, type Preference } from "../../models";
import {
  applicationInclude,
  assertPreferences,
  expireOffers,
  offerInclude,
  preferenceNames,
  roomOptions,
  studentProfile,
  tenancyOf,
} from "./rules";
import {
  ApplicationDetailSchema,
  ApplicationSchema,
  ApplicationStatusSchema,
  PreferenceInput,
  RoomOptionSchema,
  toApplication,
  toOffer,
} from "./schemas";
import { toRoom } from "../properties/schemas";

/** Up to 5 choices, first choice first. */
const Preferences = t.Array(PreferenceInput, { maxItems: 5 });
const ReviewNote = t.String({ maxLength: 2000 });

const cleanPreferences = (list: Preference[]): Preference[] =>
  list.map((p) => ({ propertyId: p.propertyId, roomTypeId: p.roomTypeId }));

/** Statuses an application can be approved or rejected from. */
const IN_REVIEW = ["submitted", "under_review"] as const;

async function load(universityId: string, id: string, transaction?: Transaction) {
  const application = await Application.findOne({ where: { id, universityId }, include: applicationInclude(universityId), transaction });
  if (!application) throw notFound("This application");
  return application;
}

/** Locks the row for a status change. Students only reach their own; anyone else's is "not found". */
async function lock(universityId: string, id: string, transaction: Transaction, studentId?: string) {
  const application = await Application.findOne({
    where: { id, universityId, ...(studentId && { studentId }) },
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  if (!application) throw notFound("This application");
  return application;
}

async function respond(universityId: string, id: string, transaction?: Transaction) {
  const application = await load(universityId, id, transaction);
  return toApplication(application, await preferenceNames([application]));
}

/** Students can only change applications while the window takes them. */
async function acceptingWindow(universityId: string, windowId: string, transaction: Transaction) {
  const window = await ApplicationWindow.findOne({ where: { id: windowId, universityId, status: { [Op.ne]: "draft" } }, transaction });
  if (!window) throw notFound("This application window");
  if (!window.isAccepting()) throw conflict("WINDOW_CLOSED", "This application window isn't taking applications right now.");
  return window;
}

export const applicationRoutes = new Elysia({ prefix: "/applications", tags: ["Applications"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  // ---------- Students ----------

  .get(
    "/mine",
    async ({ user, university }) => {
      const applications = await Application.findAll({
        where: { universityId: university.id, studentId: user.id },
        include: applicationInclude(university.id),
        order: [["createdAt", "DESC"]],
      });
      const names = await preferenceNames(applications);
      return { data: applications.map((a) => toApplication(a, names)) };
    },
    {
      member: STUDENT,
      response: dataOf(t.Array(ApplicationSchema)),
      detail: { summary: "The signed-in student's applications, newest first" },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const preferences = cleanPreferences(body.preferences ?? []);
      const id = await sequelize.transaction(async (transaction) => {
        const window = await acceptingWindow(university.id, body.windowId, transaction);
        await assertPreferences(university.id, preferences, transaction);

        const existing = await Application.findOne({
          where: { windowId: window.id, studentId: user.id },
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (existing && existing.status !== "withdrawn") {
          throw conflict("ALREADY_APPLIED", "You've already applied in this window. Edit that application instead.");
        }

        let application: Application;
        if (existing) {
          // Applying again after withdrawing reopens the same application as a draft
          application = await existing.update(
            { status: "draft", preferences, submittedAt: null, reviewerId: null, reviewNote: null, reviewedAt: null },
            { transaction },
          );
        } else {
          try {
            application = await Application.create(
              { universityId: university.id, windowId: window.id, studentId: user.id, preferences },
              { transaction },
            );
          } catch (err) {
            if (err instanceof UniqueConstraintError) {
              throw conflict("ALREADY_APPLIED", "You've already applied in this window. Edit that application instead.");
            }
            throw err;
          }
        }
        await audit(
          { user, university, meta },
          { action: "application.created", entityType: "application", entityId: application.id, changes: { windowId: window.id, preferences } },
          transaction,
        );
        return application.id;
      });
      set.status = 201;
      return { data: await respond(university.id, id) };
    },
    {
      member: STUDENT,
      body: t.Object({ windowId: Uuid, preferences: t.Optional(Preferences) }),
      response: { 201: dataOf(ApplicationSchema) },
      detail: {
        summary: "Start an application (as a draft)",
        description:
          "One per window: 409 ALREADY_APPLIED if there's one already, unless it was withdrawn, in which case it's reopened as a draft. " +
          "409 WINDOW_CLOSED outside the window's dates. Each preference is a property and a room type it offers; the first is the first choice.",
      },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const preferences = cleanPreferences(body.preferences);
      await sequelize.transaction(async (transaction) => {
        const application = await lock(university.id, params.id, transaction, user.id);
        if (application.status !== "draft") {
          throw conflict("APPLICATION_LOCKED", "Only draft applications can be changed. Withdraw it and apply again instead.");
        }
        await acceptingWindow(university.id, application.windowId, transaction);
        await assertPreferences(university.id, preferences, transaction);
        const before = application.preferences;
        await application.update({ preferences }, { transaction });
        await audit(
          { user, university, meta },
          { action: "application.updated", entityType: "application", entityId: application.id, changes: { preferences: [before, preferences] } },
          transaction,
        );
      });
      return { data: await respond(university.id, params.id) };
    },
    {
      member: STUDENT,
      params: IdParams,
      body: t.Object({ preferences: Preferences }),
      response: dataOf(ApplicationSchema),
      detail: {
        summary: "Change a draft's ranked preferences",
        description: "Replaces the whole list. 409 APPLICATION_LOCKED once submitted; 409 WINDOW_CLOSED outside the window's dates.",
      },
    },
  )

  .post(
    "/:id/submit",
    async ({ user, university, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const application = await lock(university.id, params.id, transaction, user.id);
        if (application.status !== "draft") throw conflict("APPLICATION_LOCKED", "This application has already been submitted.");
        await acceptingWindow(university.id, application.windowId, transaction);
        if (!application.preferences.length) {
          throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { preferences: "Choose at least one property and room type." });
        }
        // A property may have closed since the draft was saved
        await assertPreferences(university.id, application.preferences, transaction);
        if (!(await studentProfile(university.id, user.id, transaction))) {
          throw conflict("PROFILE_INCOMPLETE", "Fill in your student profile before you submit.");
        }
        await application.update({ status: "submitted", submittedAt: new Date() }, { transaction });
        await audit(
          { user, university, meta },
          { action: "application.submitted", entityType: "application", entityId: application.id, changes: { status: ["draft", "submitted"] } },
          transaction,
        );
      });
      return { data: await respond(university.id, params.id) };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: dataOf(ApplicationSchema),
      detail: {
        summary: "Submit a draft for review",
        description:
          "Needs at least one preference and a student profile (409 PROFILE_INCOMPLETE). 409 WINDOW_CLOSED outside the window's dates, APPLICATION_LOCKED if already submitted.",
      },
    },
  )

  .post(
    "/:id/withdraw",
    async ({ user, university, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const application = await lock(university.id, params.id, transaction, user.id);
        if (["withdrawn", "rejected"].includes(application.status)) {
          throw conflict("CANNOT_WITHDRAW", `This application is already ${application.status}.`);
        }
        const booking = await Booking.findOne({
          where: { status: { [Op.in]: [...LIVE_BOOKING_STATUSES] } },
          include: [{ model: Offer, as: "offer", required: true, where: { applicationId: application.id } }],
          transaction,
        });
        if (booking) {
          throw conflict("HAS_BOOKING", "You already have a booking from this application. Ask the housing office to cancel it.");
        }
        const before = application.status;
        await application.update({ status: "withdrawn" }, { transaction });
        const [declined] = await Offer.update(
          { status: "declined", respondedAt: new Date() },
          { where: { applicationId: application.id, status: "pending" }, transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "application.withdrawn",
            entityType: "application",
            entityId: application.id,
            changes: { status: [before, "withdrawn"], ...(declined && { offersDeclined: declined }) },
          },
          transaction,
        );
      });
      return { data: await respond(university.id, params.id) };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: dataOf(ApplicationSchema),
      detail: {
        summary: "Withdraw an application",
        description:
          "Any pending offer on it is declined. 409 HAS_BOOKING once an offer has been accepted: the booking has to be cancelled by the housing office. Applying again in the same window reopens it.",
      },
    },
  )

  // ---------- Housing office ----------

  .get(
    "",
    async ({ university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }];
      if (query.windowId) and.push({ windowId: query.windowId });
      // Drafts aren't the office's business until submitted
      and.push({ status: query.status ?? { [Op.ne]: "draft" } });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({
          [Op.or]: [
            { "$student.name$": { [Op.iLike]: like } },
            { "$student.email$": { [Op.iLike]: like } },
            { "$student.studentProfiles.matric_number$": { [Op.iLike]: like } },
          ],
        });
      }
      const { rows, count } = await Application.findAndCountAll({
        where: { [Op.and]: and },
        include: applicationInclude(university.id),
        order: parseSort(
          query.sort,
          { submittedAt: "submittedAt", createdAt: "createdAt", status: "status", name: ["student", "name"] },
          [
            ["submittedAt", "ASC"],
            ["createdAt", "ASC"],
          ],
        ),
        limit,
        offset,
        subQuery: false,
        distinct: true,
      });
      const names = await preferenceNames(rows);
      return { data: rows.map((a) => toApplication(a, names)), page: { page, pageSize, total: count } };
    },
    {
      member: ADMIN,
      query: t.Object({ ...listQuery, ...searchQuery, windowId: t.Optional(Uuid), status: t.Optional(ApplicationStatusSchema) }),
      response: pageOf(ApplicationSchema),
      detail: {
        summary: "Review queue",
        description:
          "Every status except drafts unless `status` asks for one. `q` searches the student's name, email and matric number. " +
          "Oldest submission first by default; sort by `submittedAt`, `createdAt`, `status` or `name`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ user, university, membership, params }) => {
      await expireOffers(university.id);
      const application = await load(university.id, params.id);
      if (membership.role === "student") {
        if (application.studentId !== user.id) throw notFound("This application");
      } else if (membership.role !== "uni_admin") {
        throw forbidden("Your role can't do this.", "ROLE_NOT_ALLOWED");
      }
      const offers = await Offer.findAll({ where: { applicationId: application.id }, include: offerInclude, order: [["createdAt", "DESC"]] });
      return { data: { ...toApplication(application, await preferenceNames([application])), offers: offers.map(toOffer) } };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(ApplicationDetailSchema),
      detail: { summary: "One application with its offers", description: "Admins, and the student who made it." },
    },
  )

  .get(
    "/:id/rooms",
    async ({ university, params, query }) => {
      const application = await load(university.id, params.id);
      const profile = application.student!.studentProfiles?.[0];
      const options = await roomOptions(university.id, {
        gender: profile?.gender ?? null,
        tenancy: tenancyOf(application.window!),
        preferences: application.preferences,
        all: query.all ?? false,
        propertyId: query.propertyId,
      });
      return { data: options.map((o) => ({ room: toRoom(o.room), freeBeds: o.freeBeds, preferenceRank: o.preferenceRank })) };
    },
    {
      member: ADMIN,
      params: IdParams,
      query: t.Object({ all: t.Optional(t.BooleanString()), propertyId: t.Optional(Uuid) }),
      response: dataOf(t.Array(RoomOptionSchema)),
      detail: {
        summary: "Rooms that can be offered on this application",
        description:
          "Rooms with a free bed for the window's tenancy, in a block that takes the student's gender, in an active property whose lease (if leased) covers the tenancy. " +
          "By default only rooms matching the student's preferences, in rank order; `all=true` adds every other room after them. At most 100.",
      },
    },
  )

  .post(
    "/:id/approve",
    async ({ user, university, meta, params, body }) => {
      await sequelize.transaction(async (transaction) => {
        const application = await lock(university.id, params.id, transaction);
        if (!(IN_REVIEW as readonly string[]).includes(application.status)) {
          throw conflict("APPLICATION_NOT_PENDING", `This application is ${application.status}, so it can't be approved.`);
        }
        const profile = await studentProfile(university.id, application.studentId, transaction);
        if (!profile?.verifiedAt) {
          throw conflict("STUDENT_NOT_VERIFIED", "Verify the student's enrolment (POST /v1/students/:id/verify) before approving.");
        }
        const before = application.status;
        await application.update(
          { status: "approved", reviewerId: user.id, reviewNote: body.note?.trim() || null, reviewedAt: new Date() },
          { transaction },
        );
        await audit(
          { user, university, meta },
          { action: "application.approved", entityType: "application", entityId: application.id, changes: { status: [before, "approved"] } },
          transaction,
        );
        await notify(
          application.studentId,
          university.id,
          {
            type: "application.approved",
            title: "Your housing application was approved",
            body: "The housing office will offer you a room soon.",
            link: `/applications/${application.id}`,
          },
          transaction,
        );
      });
      return { data: await respond(university.id, params.id) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ note: t.Optional(ReviewNote) }),
      response: dataOf(ApplicationSchema),
      detail: {
        summary: "Approve an application",
        description:
          "From `submitted` or `under_review` (409 APPLICATION_NOT_PENDING otherwise). The student's enrolment must be verified first (409 STUDENT_NOT_VERIFIED). Then offer a room with POST /v1/offers.",
      },
    },
  )

  .post(
    "/:id/reject",
    async ({ user, university, meta, params, body }) => {
      await sequelize.transaction(async (transaction) => {
        const application = await lock(university.id, params.id, transaction);
        if (!(IN_REVIEW as readonly string[]).includes(application.status)) {
          throw conflict("APPLICATION_NOT_PENDING", `This application is ${application.status}, so it can't be rejected.`);
        }
        const before = application.status;
        const note = body.note.trim();
        await application.update({ status: "rejected", reviewerId: user.id, reviewNote: note, reviewedAt: new Date() }, { transaction });
        await audit(
          { user, university, meta },
          {
            action: "application.rejected",
            entityType: "application",
            entityId: application.id,
            changes: { status: [before, "rejected"], reviewNote: note },
          },
          transaction,
        );
        await notify(
          application.studentId,
          university.id,
          { type: "application.rejected", title: "Your housing application was not successful", body: note, link: `/applications/${application.id}` },
          transaction,
        );
      });
      return { data: await respond(university.id, params.id) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ note: t.String({ minLength: 1, maxLength: 2000, pattern: "\\S", description: "Shown to the student." }) }),
      response: dataOf(ApplicationSchema),
      detail: {
        summary: "Reject an application, with a note for the student",
        description: "From `submitted` or `under_review` (409 APPLICATION_NOT_PENDING otherwise).",
      },
    },
  );
