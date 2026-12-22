import { QueryTypes } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { addDays, daysBetween, endOfMonth, longDate, monthName, todayIn } from "../../lib/dates";
import { emails, sendMail, type Mail } from "../../lib/mailer";
import { Booking, University, User, type BillingPeriod, type Invoice } from "../../models";
import { createInvoice, lockInvoice, rm } from "./service";

// Rent. Once a booking is confirmed, each month of its tenancy gets an invoice a week before the month
// starts, due on its first day. A part month is charged by the day. Rooms priced by semester or
// session get one invoice for the whole price. Rent stops when the student checks out.
//
// Late rent only gets the student a message and shows as overdue to staff: nobody is charged a late
// fee or moved out by the app.

/** How long before the due date a rent invoice is sent; also the least time a student gets to pay. */
const NOTICE_DAYS = 7;
const REMIND_DAYS_BEFORE = 2;

/** A new booking's first day of rent: when the tenancy starts, or today if it already has. */
export function firstRentOn(rent: { rentSen: number; rentPeriod: BillingPeriod }, tenancy: { start: string; end: string }, today: string) {
  if (!rent.rentSen) return null;
  if (rent.rentPeriod !== "month") return tenancy.start;
  const from = today > tenancy.start ? today : tenancy.start;
  return from <= tenancy.end ? from : null;
}

/** The days the next rent invoice covers, what they cost, and the first day after them still to bill. */
export function rentFrom(b: Pick<Booking, "rentSen" | "rentPeriod" | "startDate" | "endDate">, from: string) {
  if (b.rentPeriod !== "month") return { start: b.startDate, end: b.endDate, amountSen: b.rentSen, next: null };
  const lastOfMonth = endOfMonth(from);
  const end = lastOfMonth < b.endDate ? lastOfMonth : b.endDate;
  const daysInMonth = Number(lastOfMonth.slice(8));
  const amountSen = Math.round((b.rentSen * (daysBetween(from, end) + 1)) / daysInMonth);
  return { start: from, end, amountSen, next: end < b.endDate ? addDays(end, 1) : null };
}

/** `March 2027` for a whole month, otherwise the dates. */
export const periodName = (start: string, end: string) =>
  start.endsWith("-01") && end === endOfMonth(start) ? monthName(start) : `${longDate(start)} to ${longDate(end)}`;

const system = (university: University) => ({ user: null, university, meta: { requestId: null, ip: null, userAgent: null } });

/** Makes the rent invoices one booking is due, catching up if some were missed. */
async function billBookingRent(bookingId: string, now: Date) {
  const mails: Mail[] = [];
  await sequelize.transaction(async (transaction) => {
    // Checks again under lock: it may just have been cancelled or checked out
    const booking = (await Booking.findByPk(bookingId, { lock: transaction.LOCK.UPDATE, transaction }))!;
    if (!["confirmed", "checked_in"].includes(booking.status)) return;
    const university = (await University.findByPk(booking.universityId, { transaction }))!;
    const student = (await User.findByPk(booking.studentId, { transaction }))!;
    const today = todayIn(university.timezone, now);

    while (booking.nextRentOn && addDays(booking.nextRentOn, -NOTICE_DAYS) <= today) {
      const { start, end, amountSen, next } = rentFrom(booking, booking.nextRentOn);
      await booking.update({ nextRentOn: next }, { transaction });
      if (!amountSen) continue;
      const soonest = addDays(today, NOTICE_DAYS);
      const invoice = await createInvoice(
        system(university),
        booking,
        { kind: "rent", items: [{ kind: "rent", amountSen }], periodStart: start, periodEnd: end, dueOn: start < soonest ? soonest : start },
        transaction,
      );
      const title = `Rent for ${periodName(start, end)}: ${rm(amountSen)}`;
      const body = `Pay ${invoice.number} by ${longDate(invoice.dueOn)}.`;
      await notify(student.id, university.id, { type: "invoice.created", title, body, link: "/my-stay" }, transaction);
      mails.push(emails.rent(student.email, student.name, university.name, title, body));
    }
  });
  mails.forEach(sendMail);
  return mails.length;
}

function nextStep(invoice: Invoice, today: string, timezone: string): "remind" | "overdue" | null {
  if (!["unpaid", "partially_paid"].includes(invoice.status) || invoice.overdueNotifiedAt) return null;
  if (today > invoice.dueOn) return "overdue";
  const madeOn = todayIn(timezone, invoice.createdAt);
  return !invoice.remindedAt && today > madeOn && today >= addDays(invoice.dueOn, -REMIND_DAYS_BEFORE) ? "remind" : null;
}

/** Tells a student their rent is due soon, or late. Each is sent once per due date. */
async function chaseInvoice(universityId: string, invoiceId: string, now: Date) {
  let mail: Mail | undefined;
  await sequelize.transaction(async (transaction) => {
    const { booking, invoice } = await lockInvoice(universityId, invoiceId, transaction);
    const university = (await University.findByPk(universityId, { transaction }))!;
    const step = nextStep(invoice, todayIn(university.timezone, now), university.timezone);
    if (!step) return;
    const student = (await User.findByPk(booking.studentId, { transaction }))!;
    const period = periodName(invoice.periodStart!, invoice.periodEnd!);
    const left = rm(invoice.balanceSen());
    const [title, body] =
      step === "remind"
        ? [`Pay ${left} rent by ${longDate(invoice.dueOn)}`, `This is what's left to pay for ${period} on ${invoice.number}.`]
        : [`Your rent for ${period} is overdue`, `${left} was due by ${longDate(invoice.dueOn)} on ${invoice.number}. Pay it now, or talk to the housing office if you can't.`];
    await invoice.update(step === "remind" ? { remindedAt: now } : { overdueNotifiedAt: now }, { transaction });
    await notify(student.id, university.id, { type: step === "remind" ? "invoice.reminder" : "invoice.overdue", title, body, link: "/my-stay" }, transaction);
    await audit(
      system(university),
      { action: step === "remind" ? "invoice.reminded" : "invoice.overdue", entityType: "invoice", entityId: invoice.id, changes: { dueOn: invoice.dueOn } },
      transaction,
    );
    mail = emails.rent(student.email, student.name, university.name, title, body);
  });
  if (mail) sendMail(mail);
  return mail ? 1 : 0;
}

/** Makes the rent invoices that are due and chases unpaid ones. One failure doesn't stop the rest. */
export async function runRent(now = new Date()) {
  const attempt = async (what: string, work: () => Promise<number>) => {
    try {
      return await work();
    } catch (err) {
      console.error(`[jobs] rent for ${what} failed:`, err);
      return 0;
    }
  };
  const today = "(CAST(:now AS timestamptz) AT TIME ZONE u.timezone)::date";
  const replacements = { now: now.toISOString(), notice: NOTICE_DAYS, remind: REMIND_DAYS_BEFORE };
  const done = { billed: 0, chased: 0 };

  const bookings = await sequelize.query<{ id: string }>(
    `SELECT b.id FROM bookings b JOIN universities u ON u.id = b.university_id
      WHERE b.status IN ('confirmed', 'checked_in') AND u.status = 'active' AND b.next_rent_on - :notice <= ${today}
      ORDER BY b.next_rent_on, b.id`,
    { replacements, type: QueryTypes.SELECT },
  );
  for (const { id } of bookings) done.billed += await attempt(`booking ${id}`, () => billBookingRent(id, now));

  const invoices = await sequelize.query<{ id: string; university_id: string }>(
    `SELECT i.id, i.university_id FROM invoices i JOIN universities u ON u.id = i.university_id
      WHERE i.kind = 'rent' AND i.status IN ('unpaid', 'partially_paid') AND u.status = 'active' AND i.overdue_notified_at IS NULL
        AND (i.due_on < ${today} OR (i.reminded_at IS NULL AND i.due_on - :remind <= ${today}))
      ORDER BY i.due_on, i.id`,
    { replacements, type: QueryTypes.SELECT },
  );
  for (const { id, university_id } of invoices) done.chased += await attempt(`invoice ${id}`, () => chaseInvoice(university_id, id, now));
  return done;
}
