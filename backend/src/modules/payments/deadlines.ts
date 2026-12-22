import { Op, QueryTypes } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { addDays, longDate, todayIn } from "../../lib/dates";
import { emails, sendMail, type Mail } from "../../lib/mailer";
import { Invoice, University, User, type Booking } from "../../models";
import { cancelBooking } from "../bookings/cancel";
import { lockInvoice, rm } from "./service";

// Reminds students to pay for their booking, and cancels bookings nobody paid for, so their beds go
// back to other students. Run often (src/jobs.ts); each step happens once, however often it runs.
//
// - The reminder goes out two days before the due date, but not on the day the invoice was made.
// - Cancelling always comes at least a day after a reminder, even if the API was down when one was due.
// - A booking with any money paid on it is never cancelled here: the office decides.
//
// This is about the deposit and fee only. Unpaid rent never cancels a booking; see rent.ts.

const REMIND_DAYS_BEFORE = 2;

function nextStep(booking: Booking, invoice: Invoice, timezone: string, now: Date): "remind" | "cancel" | null {
  if (invoice.kind !== "booking" || booking.status !== "pending_payment" || !["unpaid", "partially_paid"].includes(invoice.status)) return null;
  const today = todayIn(timezone, now);
  if (!invoice.remindedAt) {
    const madeOn = todayIn(timezone, invoice.createdAt);
    return today > madeOn && today >= addDays(invoice.dueOn, -REMIND_DAYS_BEFORE) ? "remind" : null;
  }
  return invoice.status === "unpaid" && today > invoice.dueOn ? "cancel" : null;
}

/** Does what one invoice needs now, if anything. Checks again under lock: it may just have been paid. */
async function handle(universityId: string, invoiceId: string, now: Date): Promise<"remind" | "cancel" | null> {
  let mail: Mail | undefined;
  const step = await sequelize.transaction(async (transaction) => {
    const { booking, invoice } = await lockInvoice(universityId, invoiceId, transaction);
    const university = (await University.findByPk(universityId, { transaction }))!;
    const step = nextStep(booking, invoice, university.timezone, now);
    if (!step) return null;
    // Its deposit payment may have been voided after the student had paid some rent
    if (step === "cancel" && (await Invoice.count({ where: { bookingId: booking.id, paidSen: { [Op.gt]: 0 } }, transaction }))) return null;

    const student = (await User.findByPk(booking.studentId, { transaction }))!;
    const ctx = { user: null, university, meta: { requestId: null, ip: null, userAgent: null } };

    if (step === "cancel") {
      const reason = `${invoice.number} wasn't paid by ${longDate(invoice.dueOn)}.`;
      await cancelBooking(ctx, booking, reason, transaction);
      mail = emails.bookingCancelled(student.email, student.name, university.name, reason);
      return step;
    }

    // A reminder sent late still leaves the rest of today to pay
    const today = todayIn(university.timezone, now);
    const dueOn = invoice.dueOn < today ? today : invoice.dueOn;
    await invoice.update({ dueOn, remindedAt: now }, { transaction });
    const title = `Pay ${rm(invoice.balanceSen())} by ${longDate(dueOn)}`;
    const body =
      invoice.status === "unpaid"
        ? `If ${invoice.number} isn't paid by then, your booking is cancelled and the room goes to someone else.`
        : `This is what's left to pay on ${invoice.number}. Your booking is confirmed once it's paid.`;
    await notify(student.id, university.id, { type: "invoice.reminder", title, body, link: "/my-stay" }, transaction);
    await audit(ctx, { action: "invoice.reminded", entityType: "invoice", entityId: invoice.id, changes: { dueOn } }, transaction);
    mail = emails.paymentReminder(student.email, student.name, university.name, title, body);
    return step;
  });
  // After the commit, so nobody is emailed about something that was rolled back
  if (mail) sendMail(mail);
  return step;
}

/** Sends the reminders and makes the cancellations that are due. One failing invoice doesn't stop the rest. */
export async function runPaymentDeadlines(now = new Date()) {
  const due = await sequelize.query<{ id: string; university_id: string }>(
    `SELECT i.id, i.university_id
       FROM invoices i
       JOIN bookings b ON b.id = i.booking_id
       JOIN universities u ON u.id = i.university_id
      WHERE i.kind = 'booking' AND b.status = 'pending_payment' AND u.status = 'active'
        AND (i.status = 'unpaid' OR (i.status = 'partially_paid' AND i.reminded_at IS NULL))
        AND i.due_on - :remindDays <= (CAST(:now AS timestamptz) AT TIME ZONE u.timezone)::date
      ORDER BY i.due_on, i.id`,
    { replacements: { now: now.toISOString(), remindDays: REMIND_DAYS_BEFORE }, type: QueryTypes.SELECT },
  );
  const done = { reminded: 0, cancelled: 0 };
  for (const { id, university_id } of due) {
    try {
      const step = await handle(university_id, id, now);
      if (step === "remind") done.reminded++;
      if (step === "cancel") done.cancelled++;
    } catch (err) {
      console.error(`[jobs] payment deadline of invoice ${id} failed:`, err);
    }
  }
  return done;
}
