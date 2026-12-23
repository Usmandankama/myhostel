import { Op, QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify, type ActorContext } from "../../lib/audit";
import { addDays, longDate, todayIn } from "../../lib/dates";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { Booking, Invoice, Payment, type ApplicationWindow, type InvoiceItem, type InvoiceKind, type InvoiceStatus, type University, type User } from "../../models";

// Every change to money goes through here. An invoice, its payments and its booking's status must
// agree, so each change locks the booking first and does everything in one transaction.

type Context = ActorContext & { university: University };
type StaffContext = Context & { user: User };

/** After a payment is voided, the student has at least this long to pay again. */
const DAYS_AFTER_VOID = 3;

/** `68050` → `RM 680.50` */
export const rm = (sen: number) => `RM ${(sen / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The next `INV-000001`. The counter row stays locked until the transaction ends, so numbers have no gaps. */
async function nextNumber(universityId: string, transaction: Transaction) {
  const [row] = await sequelize.query<{ last_number: number }>(
    `INSERT INTO invoice_counters (university_id, last_number) VALUES (:universityId, 1)
     ON CONFLICT (university_id) DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    { replacements: { universityId }, type: QueryTypes.SELECT, transaction },
  );
  return `INV-${String(row!.last_number).padStart(6, "0")}`;
}

async function confirmBooking(ctx: Context, booking: Booking, transaction: Transaction) {
  await booking.update({ status: "confirmed", confirmedAt: new Date() }, { transaction });
  await audit(
    ctx,
    { action: "booking.confirmed", entityType: "booking", entityId: booking.id, changes: { status: ["pending_payment", "confirmed"] } },
    transaction,
  );
  await notify(
    booking.studentId,
    ctx.university.id,
    { type: "booking.confirmed", title: "Your booking is confirmed", link: "/my-stay" },
    transaction,
  );
}

export interface NewInvoice {
  kind: InvoiceKind;
  items: InvoiceItem[];
  dueOn: string;
  periodStart?: string;
  periodEnd?: string;
}

/** Adds an invoice to a booking. The caller holds the booking's lock, or has just created it. */
export async function createInvoice(ctx: Context, booking: Booking, values: NewInvoice, transaction: Transaction) {
  const invoice = await Invoice.create(
    {
      ...values,
      universityId: ctx.university.id,
      bookingId: booking.id,
      number: await nextNumber(ctx.university.id, transaction),
      totalSen: values.items.reduce((sum, i) => sum + i.amountSen, 0),
    },
    { transaction },
  );
  await audit(
    ctx,
    {
      action: "invoice.created",
      entityType: "invoice",
      entityId: invoice.id,
      changes: {
        number: invoice.number,
        kind: invoice.kind,
        bookingId: booking.id,
        totalSen: invoice.totalSen,
        dueOn: invoice.dueOn,
        ...(values.periodStart && { periodStart: values.periodStart, periodEnd: values.periodEnd }),
      },
    },
    transaction,
  );
  return invoice;
}

/** Bills a new booking for the window's deposit and reservation fee, or confirms it if both are zero. */
export async function billBooking(ctx: Context, booking: Booking, window: ApplicationWindow, transaction: Transaction) {
  const all: InvoiceItem[] = [
    { kind: "deposit", amountSen: window.depositSen },
    { kind: "reservation_fee", amountSen: window.reservationFeeSen },
  ];
  const items = all.filter((i) => i.amountSen > 0);
  if (!items.length) return confirmBooking(ctx, booking, transaction);

  await createInvoice(ctx, booking, { kind: "booking", items, dueOn: addDays(todayIn(ctx.university.timezone), window.paymentDueDays) }, transaction);
}

/**
 * Voids a booking's invoices, so nothing more is owed on them: all of them when it's cancelled, or with
 * `rentAfter`, only rent for days that start after that date. Money already received stays on them as
 * `paidSen`, for the office to refund. The caller holds the booking's lock.
 */
export async function voidInvoices(ctx: Context, booking: Booking, transaction: Transaction, rentAfter?: string) {
  const invoices = await Invoice.findAll({
    where: {
      bookingId: booking.id,
      status: { [Op.ne]: "void" },
      ...(rentAfter && { kind: "rent", periodStart: { [Op.gt]: rentAfter } }),
    },
    order: [["number", "ASC"]],
    transaction,
  });
  for (const invoice of invoices) {
    const before = invoice.status;
    await invoice.update({ status: "void" }, { transaction });
    await audit(
      ctx,
      { action: "invoice.voided", entityType: "invoice", entityId: invoice.id, changes: { status: [before, "void"], paidSen: invoice.paidSen } },
      transaction,
    );
  }
}

/** Locks an invoice's booking, then reads the invoice: whoever holds the booking may change its money. */
export async function lockInvoice(universityId: string, id: string, transaction: Transaction) {
  const found = await Invoice.findOne({ where: { id, universityId }, attributes: ["bookingId"], transaction });
  if (!found) throw notFound("This invoice");
  const booking = (await Booking.findByPk(found.bookingId, { lock: transaction.LOCK.UPDATE, transaction }))!;
  const invoice = (await Invoice.findByPk(id, { transaction }))!;
  return { booking, invoice };
}

const statusFor = (paidSen: number, totalSen: number): InvoiceStatus =>
  paidSen >= totalSen ? "paid" : paidSen > 0 ? "partially_paid" : "unpaid";

export interface PaymentInput {
  /** Everything that's left to pay when missing. */
  amountSen?: number;
  method: Payment["method"];
  reference?: string | null;
  paidOn?: string;
}

/** Records a payment. Paying the last of a booking's deposit and fee confirms it. */
export async function recordPayment(ctx: StaffContext, invoiceId: string, input: PaymentInput) {
  const today = todayIn(ctx.university.timezone);
  const paidOn = input.paidOn ?? today;
  if (paidOn > today) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { paidOn: "This date is in the future." });
  }

  await sequelize.transaction(async (transaction) => {
    const { booking, invoice } = await lockInvoice(ctx.university.id, invoiceId, transaction);
    if (invoice.status === "void") throw conflict("INVOICE_VOID", "This invoice was voided, so there's nothing to pay.");
    if (invoice.status === "paid") throw conflict("INVOICE_PAID", "This invoice is already paid in full.");
    const amountSen = input.amountSen ?? invoice.balanceSen();
    if (amountSen > invoice.balanceSen()) {
      throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
        amountSen: `Only ${rm(invoice.balanceSen())} is left to pay.`,
      });
    }

    const payment = await Payment.create(
      {
        universityId: ctx.university.id,
        invoiceId: invoice.id,
        amountSen,
        method: input.method,
        reference: input.reference?.trim() || null,
        paidOn,
        recordedById: ctx.user.id,
      },
      { transaction },
    );
    const before = invoice.status;
    const paidSen = invoice.paidSen + payment.amountSen;
    const status = statusFor(paidSen, invoice.totalSen);
    await invoice.update({ paidSen, status }, { transaction });
    await audit(
      ctx,
      {
        action: "payment.recorded",
        entityType: "payment",
        entityId: payment.id,
        changes: {
          invoiceId: invoice.id,
          amountSen: payment.amountSen,
          method: payment.method,
          reference: payment.reference,
          paidOn,
          invoiceStatus: [before, status],
        },
      },
      transaction,
    );

    if (invoice.kind === "booking" && status === "paid" && booking.status === "pending_payment") {
      await confirmBooking(ctx, booking, transaction);
      return;
    }
    const left = invoice.balanceSen();
    await notify(
      booking.studentId,
      ctx.university.id,
      {
        type: "payment.recorded",
        title: `We've received your payment of ${rm(payment.amountSen)}`,
        body: left ? `${rm(left)} is left to pay on ${invoice.number}.` : `${invoice.number} is paid in full.`,
        link: "/my-stay",
      },
      transaction,
    );
  });
}

/**
 * Takes back a payment recorded by mistake, or one that bounced. A confirmed booking whose deposit and fee
 * are no longer fully paid waits for payment again, with a few days to pay; a student who has already moved in stays checked in.
 */
export async function voidPayment(ctx: Context, paymentId: string, reason: string) {
  return sequelize.transaction(async (transaction) => {
    const found = await Payment.findOne({ where: { id: paymentId, universityId: ctx.university.id }, attributes: ["invoiceId"], transaction });
    if (!found) throw notFound("This payment");
    const { booking, invoice } = await lockInvoice(ctx.university.id, found.invoiceId, transaction);
    const payment = (await Payment.findByPk(paymentId, { transaction }))!;
    if (payment.voidedAt) throw conflict("PAYMENT_VOIDED", "This payment was already voided.");

    await payment.update({ voidedAt: new Date(), voidReason: reason }, { transaction });
    const before = invoice.status;
    const paidSen = invoice.paidSen - payment.amountSen;
    await invoice.update({ paidSen, status: before === "void" ? "void" : statusFor(paidSen, invoice.totalSen) }, { transaction });
    await audit(
      ctx,
      {
        action: "payment.voided",
        entityType: "payment",
        entityId: payment.id,
        changes: { invoiceId: invoice.id, amountSen: payment.amountSen, reason, invoiceStatus: [before, invoice.status] },
      },
      transaction,
    );

    if (invoice.kind === "booking" && booking.status === "confirmed") {
      await booking.update({ status: "pending_payment", confirmedAt: null }, { transaction });
      await audit(
        ctx,
        { action: "booking.unconfirmed", entityType: "booking", entityId: booking.id, changes: { status: ["confirmed", "pending_payment"] } },
        transaction,
      );
    }
    if (invoice.kind === "booking" && booking.status === "pending_payment") {
      // Without this, voiding after the due date would cancel the booking within minutes
      const soonest = addDays(todayIn(ctx.university.timezone), DAYS_AFTER_VOID);
      await invoice.update({ dueOn: invoice.dueOn < soonest ? soonest : invoice.dueOn, remindedAt: null }, { transaction });
    }
    await notify(
      booking.studentId,
      ctx.university.id,
      { type: "payment.voided", title: `Your payment of ${rm(payment.amountSen)} was voided`, body: reason, link: "/my-stay" },
      transaction,
    );
    return invoice.id;
  });
}

/** Moves the last day to pay, earlier or later. The student is told, and reminded again before the new date. */
export async function moveDueDate(ctx: Context, invoiceId: string, dueOn: string) {
  await sequelize.transaction(async (transaction) => {
    const { booking, invoice } = await lockInvoice(ctx.university.id, invoiceId, transaction);
    if (invoice.status === "void") throw conflict("INVOICE_VOID", "This invoice was voided, so there's nothing to pay.");
    if (invoice.status === "paid") throw conflict("INVOICE_PAID", "This invoice is already paid in full.");
    // Rent can be settled after the student has left
    const today = todayIn(ctx.university.timezone);
    const last = invoice.kind === "booking" ? booking.endDate : addDays(booking.endDate > today ? booking.endDate : today, 90);
    const problem =
      dueOn < today ? "Choose today or a later date."
      : dueOn > last ? `Choose a date no later than ${longDate(last)}.`
      : null;
    if (problem) throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { dueOn: problem });
    const before = invoice.dueOn;
    if (dueOn === before) return;

    await invoice.update({ dueOn, remindedAt: null, overdueNotifiedAt: null }, { transaction });
    await audit(
      ctx,
      { action: "invoice.due_date_moved", entityType: "invoice", entityId: invoice.id, changes: { dueOn: [before, dueOn] } },
      transaction,
    );
    await notify(
      booking.studentId,
      ctx.university.id,
      {
        type: "invoice.due_date_moved",
        title: `You now have until ${longDate(dueOn)} to pay`,
        body: `${rm(invoice.balanceSen())} is left to pay on ${invoice.number}.`,
        link: "/my-stay",
      },
      transaction,
    );
  });
}
