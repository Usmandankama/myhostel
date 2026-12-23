import { Elysia, t } from "elysia";
import { Op, type Includeable, type Order, type WhereOptions } from "sequelize";
import { todayIn } from "../../lib/dates";
import { env } from "../../config/env";
import { badRequest, conflict, notFound } from "../../lib/errors";
import {
  DateOnly,
  IdParams,
  Uuid,
  dataOf,
  errorResponses,
  isRealDate,
  likePattern,
  listQuery,
  oneOf,
  pageOf,
  paginate,
  parseSort,
  searchQuery,
} from "../../lib/http";
import { ADMIN, STAFF, STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Booking, Invoice, Payment, Room, User, INVOICE_KINDS } from "../../models";
import { studentInclude } from "../bookings/rules";
import { InvoiceStatusSchema } from "../bookings/schemas";
import { assertManages, canManage, roomInclude } from "../properties/access";
import { InvoiceDetailSchema, InvoiceSchema, OfficePaymentMethodSchema, toInvoice, toInvoiceDetail } from "./schemas";
import { moveDueDate, recordPayment, voidPayment } from "./service";

const invoiceInclude = (universityId: string): Includeable[] => [
  {
    model: Booking,
    as: "booking",
    required: true,
    include: [studentInclude(universityId), { model: Room, as: "room", required: true, include: roomInclude }],
  },
];

const paymentsInclude: Includeable = {
  model: Payment,
  as: "payments",
  required: false,
  include: [{ model: User, as: "recordedBy", required: false, attributes: ["id", "name"] }],
};
const oldestPaymentFirst = [{ model: Payment, as: "payments" }, "createdAt", "ASC"] as const;

async function loadDetail(universityId: string, id: string) {
  const invoice = await Invoice.findOne({
    where: { id, universityId },
    include: [...invoiceInclude(universityId), paymentsInclude],
    order: [oldestPaymentFirst] as unknown as Order,
  });
  if (!invoice) throw notFound("This invoice");
  return invoice;
}

export const invoiceRoutes = new Elysia({ prefix: "/invoices", tags: ["Payments"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "/mine",
    async ({ user, university }) => {
      const invoices = await Invoice.findAll({
        where: { universityId: university.id, "$booking.student_id$": user.id },
        include: [...invoiceInclude(university.id), paymentsInclude],
        order: [["createdAt", "DESC"], oldestPaymentFirst] as unknown as Order,
      });
      return { data: invoices.map(toInvoiceDetail) };
    },
    {
      member: STUDENT,
      response: dataOf(t.Array(InvoiceDetailSchema)),
      detail: { summary: "The signed-in student's invoices and their payments, newest first" },
    },
  )

  .get(
    "",
    async ({ university, membership, query }) => {
      if (query.propertyId) assertManages(membership, query.propertyId);
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }];
      if (membership.role !== "uni_admin") and.push({ "$booking.room.block.property_id$": { [Op.in]: membership.propertyIds } });
      if (query.status) and.push({ status: query.status });
      if (query.kind) and.push({ kind: query.kind });
      if (query.bookingId) and.push({ bookingId: query.bookingId });
      if (query.overdue) {
        and.push({ status: { [Op.in]: ["unpaid", "partially_paid"] }, dueOn: { [Op.lt]: todayIn(university.timezone) } });
      }
      if (query.propertyId) and.push({ "$booking.room.block.property_id$": query.propertyId });
      if (query.studentId) and.push({ "$booking.student_id$": query.studentId });
      if (query.q) {
        const like = { [Op.iLike]: likePattern(query.q) };
        and.push({
          [Op.or]: [
            { number: like },
            { "$booking.student.name$": like },
            { "$booking.student.email$": like },
            { "$booking.student.studentProfiles.matric_number$": like },
          ],
        });
      }
      const { rows, count } = await Invoice.findAndCountAll({
        where: { [Op.and]: and },
        include: invoiceInclude(university.id),
        order: parseSort(
          query.sort,
          { createdAt: "createdAt", number: "number", status: "status", totalSen: "totalSen", dueOn: "dueOn" },
          [["createdAt", "DESC"]],
        ),
        limit,
        offset,
        subQuery: false,
        distinct: true,
      });
      return { data: rows.map(toInvoice), page: { page, pageSize, total: count } };
    },
    {
      member: STAFF,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        status: t.Optional(InvoiceStatusSchema),
        kind: t.Optional(oneOf(INVOICE_KINDS)),
        bookingId: t.Optional(Uuid),
        overdue: t.Optional(t.BooleanString({ description: "Only invoices with money left to pay after their due date." })),
        propertyId: t.Optional(Uuid),
        studentId: t.Optional(Uuid),
      }),
      response: pageOf(InvoiceSchema),
      detail: {
        summary: "List invoices",
        description:
          "Property managers see their properties' invoices only (403 PROPERTY_NOT_ALLOWED for another `propertyId`). " +
          "`q` searches the invoice number and the student's name, email and matric number. Newest first by default; sort by `createdAt`, `number`, `status`, `totalSen` or `dueOn`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ user, university, membership, params }) => {
      const invoice = await loadDetail(university.id, params.id);
      const booking = invoice.booking!;
      const allowed =
        membership.role === "student" ? booking.studentId === user.id : canManage(membership, booking.room!.block!.propertyId);
      if (!allowed) throw notFound("This invoice");
      return { data: toInvoiceDetail(invoice) };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(InvoiceDetailSchema),
      detail: { summary: "One invoice with its payments", description: "The student it belongs to, admins, and the property's managers." },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      if (!isRealDate(body.dueOn)) {
        throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { dueOn: "This isn't a real date." });
      }
      await moveDueDate({ user, university, meta }, params.id, body.dueOn);
      return { data: toInvoiceDetail(await loadDetail(university.id, params.id)) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ dueOn: DateOnly }),
      response: dataOf(InvoiceDetailSchema),
      detail: {
        summary: "Move an invoice's due date",
        description:
          "To give a student longer to pay, for example. From today up to the end of the tenancy; rent can go 90 days past that. The student is told, and reminded again before the new date. " +
          "409 INVOICE_PAID or INVOICE_VOID.",
      },
    },
  )

  .post(
    "/:id/payments",
    async ({ user, university, meta, params, body, set }) => {
      if (body.paidOn && !isRealDate(body.paidOn)) {
        throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { paidOn: "This isn't a real date." });
      }
      await recordPayment({ user, university, meta }, params.id, body);
      set.status = 201;
      return { data: toInvoiceDetail(await loadDetail(university.id, params.id)) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({
        amountSen: t.Integer({ minimum: 1, maximum: 200_000_000 }),
        method: OfficePaymentMethodSchema,
        reference: t.Optional(t.Nullable(t.String({ maxLength: 100, description: "Receipt, transfer or cheque number." }))),
        paidOn: t.Optional(DateOnly),
      }),
      response: { 201: dataOf(InvoiceDetailSchema) },
      detail: {
        summary: "Record a payment taken at the office",
        description:
          "Part payments are fine; more than what's left is a 400 on `amountSen`. `paidOn` is the day the money was received, today by default. " +
          "Paying the deposit and fee in full confirms the booking. Returns the invoice. 409 INVOICE_PAID or INVOICE_VOID.",
      },
    },
  )

  .post(
    "/:id/test-payment",
    async ({ user, university, meta, params, set }) => {
      if (!env.testPayments) throw conflict("ONLINE_PAYMENT_OFF", "Online payment isn't available yet. Pay at the housing office.");
      const invoice = await loadDetail(university.id, params.id);
      if (invoice.booking!.studentId !== user.id) throw notFound("This invoice");
      const reference = `TEST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      await recordPayment({ user, university, meta }, params.id, { method: "test", reference });
      set.status = 201;
      return { data: toInvoiceDetail(await loadDetail(university.id, params.id)) };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: { 201: dataOf(InvoiceDetailSchema) },
      detail: {
        summary: "Pretend to pay an invoice online",
        description:
          "Stands in for a payment gateway until there is one: no money moves, it always succeeds, and it pays everything left on the student's own invoice, " +
          "with method `test`. Otherwise the same as a payment at the office, so paying the deposit and fee confirms the booking. " +
          "409 INVOICE_PAID, INVOICE_VOID, or ONLINE_PAYMENT_OFF in production.",
      },
    },
  );

export const paymentRoutes = new Elysia({ prefix: "/payments", tags: ["Payments"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .post(
    "/:id/void",
    async ({ user, university, meta, params, body }) => {
      const invoiceId = await voidPayment({ user, university, meta }, params.id, body.reason.trim());
      return { data: toInvoiceDetail(await loadDetail(university.id, invoiceId)) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ reason: t.String({ minLength: 1, maxLength: 1000, pattern: "\\S", description: "Shown to the student." }) }),
      response: dataOf(InvoiceDetailSchema),
      detail: {
        summary: "Void a payment recorded by mistake, or one that bounced",
        description:
          "The payment stays on the invoice, marked void, and its amount is owed again. A `confirmed` booking goes back to `pending_payment` if it was for the deposit and fee; " +
          "a student who has checked in stays checked in. The due date moves to at least three days from now. Returns the invoice. 409 PAYMENT_VOIDED.",
      },
    },
  );
