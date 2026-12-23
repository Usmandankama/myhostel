import { beforeAll, describe, expect, test } from "bun:test";
import { sentMail } from "../src/lib/mailer";
import { Application, ApplicationWindow, AuditLog, Block, Booking, Invoice, Notification, Offer, Property, Room, RoomType, University, User } from "../src/models";
import { runPaymentDeadlines } from "../src/modules/payments/deadlines";
import { call, createStaff, createStudent } from "./helpers";

// Runs in a university of its own. Time moves by telling the job what day it is.

let uni: string;
let admin: string;
let manager: string;
let blockId: string;
let roomTypeId: string;

const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(Date.now() + days * DAY);
const isoDay = (days: number) => at(days).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });

const windows: Record<number, string> = {};

/** A student who accepted an offer today, with so many days to pay RM 350. */
async function book(name: string, paymentDueDays = 7) {
  windows[paymentDueDays] ??= (
    await ApplicationWindow.create({
      universityId: uni, name: `Due in ${paymentDueDays}`, opensAt: at(-1), closesAt: at(1), tenancyStart: "2027-03-01", tenancyEnd: "2027-07-31",
      status: "open", depositSen: 30_000, reservationFeeSen: 5_000, paymentDueDays,
    })
  ).id;
  const student = await createStudent(uni, name, { gender: "female" });
  const room = await Room.create({ universityId: uni, blockId, roomTypeId, number: `D-${name}` });
  const application = await Application.create({ universityId: uni, windowId: windows[paymentDueDays]!, studentId: student.id, status: "approved", preferences: [] });
  const offer = await Offer.create({ universityId: uni, applicationId: application.id, roomId: room.id, expiresAt: at(1) });
  const res = await call("POST", `/v1/offers/${offer.id}/accept`, { token: student.token, uni });
  expect(res.status).toBe(201);
  const email = (await User.findByPk(student.id))!.email;
  return { student, email, roomId: room.id, applicationId: application.id, bookingId: res.body.data.id as string, invoiceId: res.body.data.invoice.id as string };
}

const pay = (id: string, amountSen: number) => call("POST", `/v1/invoices/${id}/payments`, { token: admin, uni, body: { amountSen, method: "cash" } });
const move = (id: string, dueOn: string, token = admin) => call("PATCH", `/v1/invoices/${id}`, { token, uni, body: { dueOn } });
const statusOf = async (b: { bookingId: string }) => (await Booking.findByPk(b.bookingId))!.status;
const reminders = (b: { student: { id: string } }) => Notification.count({ where: { userId: b.student.id, type: "invoice.reminder" } });
const mailTo = (email: string) => sentMail.filter((m) => m.to === email).map((m) => m.subject);

beforeAll(async () => {
  uni = (await University.create({ slug: `deadlines-${crypto.randomUUID().slice(0, 8)}`, name: "Deadlines Test University" })).id;
  const hall = await Property.create({ universityId: uni, name: "Due Hall", address: "1 Late Road", ownershipType: "owned" });
  blockId = (await Block.create({ universityId: uni, propertyId: hall.id, name: "Block D", genderRestriction: "mixed" })).id;
  roomTypeId = (await RoomType.create({ universityId: uni, name: "Single", capacity: 1, basePriceSen: 65_000, billingPeriod: "month" })).id;
  admin = (await createStaff(uni, "Dee Admin", "uni_admin")).token;
  manager = (await createStaff(uni, "Dan Manager", "property_manager", [hall.id])).token;
});

describe("the payment deadline job", () => {
  test("reminds once, two days before, then cancels the day after the due date and frees the bed", async () => {
    const b = await book("Lena");
    await runPaymentDeadlines(at(4));
    expect(await reminders(b)).toBe(0);

    await runPaymentDeadlines(at(5));
    await runPaymentDeadlines(at(6));
    expect(await reminders(b)).toBe(1);
    expect(mailTo(b.email)).toHaveLength(1);
    expect(mailTo(b.email)[0]).toStartWith("Pay RM 350.00 by ");

    // The due date itself is still in time
    await runPaymentDeadlines(at(7));
    expect(await statusOf(b)).toBe("pending_payment");

    await runPaymentDeadlines(at(8));
    await runPaymentDeadlines(at(9));
    const booking = await call("GET", "/v1/bookings/mine", { token: b.student.token, uni });
    expect(booking.body.data[0]).toMatchObject({ status: "cancelled", invoice: { status: "void", balanceSen: 0 } });
    expect(booking.body.data[0].cancelReason).toMatch(/^INV-\d{6} wasn't paid by \d+ \w+ \d{4}\.$/);
    expect(await Notification.count({ where: { userId: b.student.id, type: "booking.cancelled" } })).toBe(1);
    expect(mailTo(b.email)).toEqual([expect.any(String), "Your booking was cancelled"]);
    // The audit log shows nobody did it
    const log = await AuditLog.findAll({ where: { entityId: b.bookingId, action: "booking.cancelled" } });
    expect(log.map((l) => l.actorId)).toEqual([null]);

    // The room can be offered to her again
    const again = await call("POST", "/v1/offers", { token: admin, uni, body: { applicationId: b.applicationId, roomId: b.roomId } });
    expect(again.status).toBe(201);
  });

  test("never cancels a booking that's paid, part paid, or already confirmed", async () => {
    const paid = await book("Paid");
    const part = await book("Part");
    await pay(paid.invoiceId, 35_000);
    await pay(part.invoiceId, 100);
    for (const day of [5, 8, 30]) await runPaymentDeadlines(at(day));
    expect(await statusOf(paid)).toBe("confirmed");
    expect(await reminders(paid)).toBe(0);
    // Part paid: reminded once, then left to the office
    expect(await statusOf(part)).toBe("pending_payment");
    expect(await reminders(part)).toBe(1);
  });

  test("a one-day deadline still gets a reminder on the due date, not at once", async () => {
    const b = await book("Quick", 1);
    await runPaymentDeadlines(at(0));
    expect(await reminders(b)).toBe(0);
    await runPaymentDeadlines(at(1));
    expect(await reminders(b)).toBe(1);
    expect(await statusOf(b)).toBe("pending_payment");
    await runPaymentDeadlines(at(2));
    expect(await statusOf(b)).toBe("cancelled");
  });

  test("if the API was down when the reminder was due, the student is still warned a day before", async () => {
    const b = await book("Down");
    await runPaymentDeadlines(at(20));
    await runPaymentDeadlines(at(20));
    expect(await statusOf(b)).toBe("pending_payment");
    expect((await Invoice.findByPk(b.invoiceId))!.dueOn).toBe(isoDay(20));
    await runPaymentDeadlines(at(21));
    expect(await statusOf(b)).toBe("cancelled");
  });

  test("two runs at once do everything once", async () => {
    const b = await book("Twice");
    await Promise.all([runPaymentDeadlines(at(6)), runPaymentDeadlines(at(6))]);
    expect(await reminders(b)).toBe(1);
    await Promise.all([runPaymentDeadlines(at(8)), runPaymentDeadlines(at(8))]);
    expect(await Notification.count({ where: { userId: b.student.id, type: "booking.cancelled" } })).toBe(1);
    expect(mailTo(b.email)).toHaveLength(2);
  });
});

describe("moving the due date", () => {
  test("gives more time, tells the student and reminds again", async () => {
    const b = await book("Moved");
    await runPaymentDeadlines(at(6));
    const res = await move(b.invoiceId, isoDay(14));
    expect(res.status).toBe(200);
    expect(res.body.data.dueOn).toBe(isoDay(14));
    expect(await Notification.count({ where: { userId: b.student.id, type: "invoice.due_date_moved" } })).toBe(1);
    await runPaymentDeadlines(at(8));
    expect([await statusOf(b), await reminders(b)]).toEqual(["pending_payment", 1]);
    await runPaymentDeadlines(at(12));
    expect(await reminders(b)).toBe(2);
    await runPaymentDeadlines(at(15));
    expect(await statusOf(b)).toBe("cancelled");
    expect((await move(b.invoiceId, isoDay(20))).body.error.code).toBe("INVOICE_VOID");
  });

  test("only admins, only sensible dates, only while money is owed", async () => {
    const b = await book("Rules");
    for (const dueOn of [isoDay(-1), "2027-02-30", "2027-08-01"]) {
      const res = await move(b.invoiceId, dueOn);
      expect(res.status).toBe(400);
      expect(res.body.error.fields.dueOn).toBeDefined();
    }
    for (const token of [manager, b.student.token]) expect((await move(b.invoiceId, isoDay(9), token)).status).toBe(403);
    await pay(b.invoiceId, 35_000);
    expect((await move(b.invoiceId, isoDay(9))).body.error.code).toBe("INVOICE_PAID");
  });
});

test("voiding a payment after the due date gives a few days to pay again", async () => {
  const b = await book("Bounce");
  const paid = await pay(b.invoiceId, 35_000);
  await Invoice.update({ dueOn: isoDay(-5) }, { where: { id: b.invoiceId } });
  const res = await call("POST", `/v1/payments/${paid.body.data.payments[0].id}/void`, { token: admin, uni, body: { reason: "Cheque bounced" } });
  expect(res.body.data).toMatchObject({ dueOn: isoDay(3), booking: { status: "pending_payment" } });
  await runPaymentDeadlines(at(0));
  await runPaymentDeadlines(at(3));
  expect(await statusOf(b)).toBe("pending_payment");
  await runPaymentDeadlines(at(4));
  expect(await statusOf(b)).toBe("cancelled");
});

test("staff can list what's overdue, and windows carry the number of days", async () => {
  const b = await book("Overdue");
  const list = () => call("GET", "/v1/invoices?overdue=true&q=overdue", { token: manager, uni });
  expect((await list()).body.data).toEqual([]);
  await Invoice.update({ dueOn: isoDay(-1) }, { where: { id: b.invoiceId } });
  expect((await list()).body.data.map((i: any) => i.id)).toEqual([b.invoiceId]);

  const path = `/v1/application-windows/${windows[7]}`;
  expect((await call("PATCH", path, { token: admin, uni, body: { paymentDueDays: 0 } })).status).toBe(400);
  expect((await call("PATCH", path, { token: admin, uni, body: { paymentDueDays: 10 } })).body.data.paymentDueDays).toBe(10);
  // Invoices already sent keep their date
  expect((await Invoice.findByPk(b.invoiceId))!.dueOn).toBe(isoDay(-1));
});
