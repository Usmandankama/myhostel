import { Elysia, t } from "elysia";
import type { WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { DateOnly, DateTime, IdParams, Sen, dataOf, errorResponses, isRealDate } from "../../lib/http";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Application, ApplicationWindow, Offer, type Membership } from "../../models";
import { uniqueField } from "../properties/access";
import { WindowSchema, WindowStatusSchema, toWindow } from "./schemas";

const NAME_TAKEN = "Another application window already has this name.";

const editable = {
  name: t.String({ minLength: 1, maxLength: 100 }),
  opensAt: DateTime,
  closesAt: DateTime,
  tenancyStart: DateOnly,
  tenancyEnd: DateOnly,
  offerExpiryHours: t.Integer({ minimum: 1, maximum: 720 }),
  paymentDueDays: t.Integer({ minimum: 1, maximum: 90 }),
  depositSen: Sen,
  reservationFeeSen: Sen,
};

interface WindowDates {
  opensAt: Date;
  closesAt: Date;
  tenancyStart: string;
  tenancyEnd: string;
}

function checkDates(d: WindowDates) {
  const fields: Record<string, string> = {};
  if (Number.isNaN(d.opensAt.getTime())) fields.opensAt = "Enter a real date and time.";
  if (Number.isNaN(d.closesAt.getTime())) fields.closesAt = "Enter a real date and time.";
  else if (d.closesAt <= d.opensAt) fields.closesAt = "Applications must close after they open.";
  if (!isRealDate(d.tenancyStart)) fields.tenancyStart = "Enter a real date.";
  if (!isRealDate(d.tenancyEnd)) fields.tenancyEnd = "Enter a real date.";
  else if (d.tenancyEnd <= d.tenancyStart) fields.tenancyEnd = "The tenancy must end after it starts.";
  if (Object.keys(fields).length) throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", fields);
}

/** Students only see open windows; anything else is "not found" to them. */
const visibleTo = (membership: Membership): WhereOptions => (membership.role === "student" ? { status: "open" } : {});

async function findWindow(universityId: string, id: string, membership?: Membership) {
  const window = await ApplicationWindow.findOne({ where: { id, universityId, ...(membership && visibleTo(membership)) } });
  if (!window) throw notFound("This application window");
  return window;
}

export const windowRoutes = new Elysia({ prefix: "/application-windows", tags: ["Application windows"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, membership, query }) => {
      const where: WhereOptions = { universityId: university.id, ...visibleTo(membership) };
      if (query.status && membership.role !== "student") Object.assign(where, { status: query.status });
      const windows = await ApplicationWindow.findAll({ where, order: [["opensAt", "DESC"]] });
      return { data: windows.map(toWindow) };
    },
    {
      member: "any",
      query: t.Object({ status: t.Optional(WindowStatusSchema) }),
      response: dataOf(t.Array(WindowSchema)),
      detail: {
        summary: "List application windows, newest first",
        description:
          "Students see open windows only, and `status` is ignored for them. `acceptingApplications` says whether they can apply right now.",
      },
    },
  )

  .get(
    "/:id",
    async ({ university, membership, params }) => ({ data: toWindow(await findWindow(university.id, params.id, membership)) }),
    {
      member: "any",
      params: IdParams,
      response: dataOf(WindowSchema),
      detail: { summary: "One application window", description: "Students get 404 for windows that aren't open." },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const dates = { ...body, opensAt: new Date(body.opensAt), closesAt: new Date(body.closesAt) };
      checkDates(dates);
      const window = await sequelize.transaction(async (transaction) => {
        const window = await uniqueField("name", NAME_TAKEN, () =>
          ApplicationWindow.create({ universityId: university.id, ...dates, name: body.name.trim() }, { transaction }),
        );
        await audit(
          { user, university, meta },
          { action: "application_window.created", entityType: "application_window", entityId: window.id, changes: body },
          transaction,
        );
        return window;
      });
      set.status = 201;
      return { data: toWindow(window) };
    },
    {
      member: ADMIN,
      body: t.Object({
        name: editable.name,
        opensAt: editable.opensAt,
        closesAt: editable.closesAt,
        tenancyStart: editable.tenancyStart,
        tenancyEnd: editable.tenancyEnd,
        offerExpiryHours: t.Optional(editable.offerExpiryHours),
        paymentDueDays: t.Optional(editable.paymentDueDays),
        depositSen: t.Optional(editable.depositSen),
        reservationFeeSen: t.Optional(editable.reservationFeeSen),
      }),
      response: { 201: dataOf(WindowSchema) },
      detail: {
        summary: "Create an application window",
        description: "Starts as a draft; open it with POST /application-windows/:id/open. Offers expire after 72 hours unless `offerExpiryHours` says otherwise, and invoices are due 7 days after accepting unless `paymentDueDays` does.",
      },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const window = await sequelize.transaction(async (transaction) => {
        const window = await ApplicationWindow.findOne({
          where: { id: params.id, universityId: university.id },
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (!window) throw notFound("This application window");

        const values: Partial<ApplicationWindow> = {};
        if (body.name !== undefined) values.name = body.name.trim();
        if (body.opensAt !== undefined) values.opensAt = new Date(body.opensAt);
        if (body.closesAt !== undefined) values.closesAt = new Date(body.closesAt);
        if (body.tenancyStart !== undefined) values.tenancyStart = body.tenancyStart;
        if (body.tenancyEnd !== undefined) values.tenancyEnd = body.tenancyEnd;
        if (body.offerExpiryHours !== undefined) values.offerExpiryHours = body.offerExpiryHours;
        if (body.paymentDueDays !== undefined) values.paymentDueDays = body.paymentDueDays;
        if (body.depositSen !== undefined) values.depositSen = body.depositSen;
        if (body.reservationFeeSen !== undefined) values.reservationFeeSen = body.reservationFeeSen;

        const changes = diff(window.get(), values);
        if (!Object.keys(changes).length) return window;
        checkDates({ ...window.get(), ...values });

        // Offers and bookings already carry these dates
        if (changes.tenancyStart || changes.tenancyEnd) {
          const offers = await Offer.count({
            include: [{ model: Application, as: "application", required: true, where: { windowId: window.id } }],
            transaction,
          });
          if (offers) {
            throw conflict("WINDOW_HAS_OFFERS", "Rooms have already been offered for this tenancy, so its dates can't change.");
          }
        }

        await uniqueField("name", NAME_TAKEN, () => window.update(values, { transaction }));
        await audit(
          { user, university, meta },
          { action: "application_window.updated", entityType: "application_window", entityId: window.id, changes },
          transaction,
        );
        return window;
      });
      return { data: toWindow(window) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Partial(t.Object(editable)),
      response: dataOf(WindowSchema),
      detail: {
        summary: "Edit an application window",
        description: "The tenancy dates can't change once a room has been offered in this window (409 WINDOW_HAS_OFFERS). A new deposit, fee or `paymentDueDays` applies to offers accepted from then on.",
      },
    },
  )

  .post(
    "/:id/open",
    async ({ user, university, meta, params }) => {
      const window = await sequelize.transaction(async (transaction) => {
        const window = await ApplicationWindow.findOne({
          where: { id: params.id, universityId: university.id },
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (!window) throw notFound("This application window");
        if (window.status === "open") return window;
        if (window.closesAt <= new Date()) {
          throw conflict("CLOSES_AT_PASSED", "This window's closing time has passed. Move `closesAt` later first.");
        }
        const before = window.status;
        await window.update({ status: "open" }, { transaction });
        await audit(
          { user, university, meta },
          { action: "application_window.opened", entityType: "application_window", entityId: window.id, changes: { status: [before, "open"] } },
          transaction,
        );
        return window;
      });
      return { data: toWindow(window) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(WindowSchema),
      detail: {
        summary: "Open a window to students",
        description:
          "Students can see it from now on, and apply between `opensAt` and `closesAt`. A closed window can be reopened. 409 CLOSES_AT_PASSED if `closesAt` is in the past.",
      },
    },
  )

  .post(
    "/:id/close",
    async ({ user, university, meta, params }) => {
      const window = await sequelize.transaction(async (transaction) => {
        const window = await ApplicationWindow.findOne({
          where: { id: params.id, universityId: university.id },
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (!window) throw notFound("This application window");
        if (window.status === "closed") return window;
        const before = window.status;
        await window.update({ status: "closed" }, { transaction });
        // Submissions are over: what's in is now being reviewed
        const [, reviewing] = await Application.update(
          { status: "under_review" },
          { where: { windowId: window.id, status: "submitted" }, transaction, returning: true },
        );
        await audit(
          { user, university, meta },
          {
            action: "application_window.closed",
            entityType: "application_window",
            entityId: window.id,
            changes: { status: [before, "closed"], applicationsUnderReview: reviewing.length },
          },
          transaction,
        );
        return window;
      });
      return { data: toWindow(window) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(WindowSchema),
      detail: {
        summary: "Close a window",
        description:
          "Students can no longer apply or submit, and the window disappears from their list. Submitted applications move to `under_review`; drafts stay drafts. Reviewing and offering continue as before.",
      },
    },
  );
