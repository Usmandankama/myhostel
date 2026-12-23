import { beforeAll, describe, expect, test } from "bun:test";
import { Application, ApplicationWindow, AuditLog, Block, Booking, Notification, Offer, Property, Room, RoomType, University } from "../src/models";
import { call, createStaff, createStudent } from "./helpers";

// Runs in a university of its own, so invoice numbers start at 1 and other test files aren't affected.

type Student = Awaited<ReturnType<typeof createStudent>>;

let uni: string;
let admin: string;
let manager: string; // runs the hall
let outsider: string; // runs nothing
let hall: string;
let blockId: string;
let roomTypeId: string;
let paidWindow: string; // RM 300 deposit, RM 50 fee
let freeWindow: string; // nothing to pay

const DAY = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * DAY).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });

/** A new student who has just accepted an offer in a room of their own. */
async function book(name: string, windowId = paidWindow) {
  const student = await createStudent(uni, name, { gender: "female" });
  const room = await Room.create({ universityId: uni, blockId, roomTypeId, number: `R-${name}` });
  const application = await Application.create({ universityId: uni, windowId, studentId: student.id, status: "approved", preferences: [] });
  const offer = await Offer.create({ universityId: uni, applicationId: application.id, roomId: room.id, expiresAt: new Date(Date.now() + DAY) });
  const res = await call("POST", `/v1/offers/${offer.id}/accept`, { token: student.token, uni });
  expect(res.status).toBe(201);
  return { student, booking: res.body.data, invoiceId: res.body.data.invoice?.id as string };
}

const pay = (invoiceId: string, body: Record<string, unknown>, token = admin) =>
  call("POST", `/v1/invoices/${invoiceId}/payments`, { token, uni, body: { method: "cash", ...body } });
const voidPayment = (id: string, reason = "Typed the wrong amount", token = admin) =>
  call("POST", `/v1/payments/${id}/void`, { token, uni, body: { reason } });
const bookingOf = async (id: string) => (await call("GET", `/v1/bookings/${id}`, { token: admin, uni })).body.data;
const notified = (s: Student, type: string) => Notification.count({ where: { userId: s.id, type } });

beforeAll(async () => {
  uni = (await University.create({ slug: `payments-${crypto.randomUUID().slice(0, 8)}`, name: "Payments Test University" })).id;
  hall = (await Property.create({ universityId: uni, name: "Pay Hall", address: "1 Money Road", ownershipType: "owned" })).id;
  blockId = (await Block.create({ universityId: uni, propertyId: hall, name: "Block P", genderRestriction: "mixed" })).id;
  roomTypeId = (await RoomType.create({ universityId: uni, name: "Single", capacity: 1, basePriceSen: 65_000, billingPeriod: "month" })).id;
  admin = (await createStaff(uni, "Ana Admin", "uni_admin")).token;
  manager = (await createStaff(uni, "Mo Manager", "property_manager", [hall])).token;
  outsider = (await createStaff(uni, "Oz Outsider", "property_manager")).token;
  const window = { universityId: uni, opensAt: new Date(Date.now() - DAY), closesAt: new Date(Date.now() + DAY), tenancyStart: "2027-03-01", tenancyEnd: "2027-07-31", status: "open" as const };
  paidWindow = (await ApplicationWindow.create({ ...window, name: "Paid", depositSen: 30_000, reservationFeeSen: 5_000 })).id;
  freeWindow = (await ApplicationWindow.create({ ...window, name: "Free" })).id;
});

describe("invoices", () => {
  test("accepting an offer bills the deposit and fee as they were then", async () => {
    const { student, booking, invoiceId } = await book("Nora");
    expect(booking.status).toBe("pending_payment");
    expect(booking.invoice).toEqual({ id: invoiceId, number: "INV-000001", kind: "booking", periodStart: null, periodEnd: null, status: "unpaid", totalSen: 35_000, paidSen: 0, balanceSen: 35_000, dueOn: isoDay(7) });

    // A later change to the window doesn't change what she owes
    await call("PATCH", `/v1/application-windows/${paidWindow}`, { token: admin, uni, body: { depositSen: 99_000 } });
    const mine = await call("GET", "/v1/invoices/mine", { token: student.token, uni });
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0]).toMatchObject({
      totalSen: 35_000,
      items: [
        { kind: "deposit", amountSen: 30_000 },
        { kind: "reservation_fee", amountSen: 5_000 },
      ],
      payments: [],
      room: { number: "R-Nora", property: { id: hall, name: "Pay Hall" } },
    });
    await call("PATCH", `/v1/application-windows/${paidWindow}`, { token: admin, uni, body: { depositSen: 30_000 } });
  });

  test("with nothing to pay, the booking is confirmed at once", async () => {
    const { student, booking } = await book("Fred", freeWindow);
    expect(booking).toMatchObject({ status: "confirmed", invoice: null });
    expect(booking.confirmedAt).not.toBeNull();
    expect(await notified(student, "booking.confirmed")).toBe(1);
  });

  test("numbers count up without repeats, even when students accept together", async () => {
    const booked = await Promise.all(["P1", "P2", "P3", "P4"].map((n) => book(n)));
    expect(booked.map((b) => b.booking.invoice.number).sort()).toEqual(["INV-000002", "INV-000003", "INV-000004", "INV-000005"]);
  });

  test("students see their own, managers their properties', admins all", async () => {
    const { student, invoiceId } = await book("Vera");
    const other = await createStudent(uni, "Other");
    const get = (token: string) => call("GET", `/v1/invoices/${invoiceId}`, { token, uni });
    expect((await get(student.token)).status).toBe(200);
    expect((await get(manager)).status).toBe(200);
    expect((await get(other.token)).status).toBe(404);
    expect((await get(outsider)).status).toBe(404);

    const list = (token: string, query = "") => call("GET", `/v1/invoices${query}`, { token, uni });
    expect((await list(student.token)).status).toBe(403);
    expect((await list(outsider)).body.page.total).toBe(0);
    expect((await list(outsider, `?propertyId=${hall}`)).body.error.code).toBe("PROPERTY_NOT_ALLOWED");
    expect((await list(manager)).body.page.total).toBe((await list(admin)).body.page.total);
    expect((await list(admin, "?q=vera")).body.data.map((i: any) => i.id)).toEqual([invoiceId]);
    expect((await list(admin, "?q=INV-000001")).body.data.map((i: any) => i.student.name)).toEqual(["Nora"]);
    expect((await list(admin, `?studentId=${student.id}&status=unpaid`)).body.page.total).toBe(1);
    expect((await list(admin, "?status=paid")).body.page.total).toBe(0);

    // Another university's admin finds nothing
    const elsewhere = (await University.create({ slug: `else-${crypto.randomUUID().slice(0, 8)}`, name: "Elsewhere" })).id;
    const theirAdmin = (await createStaff(elsewhere, "Tia", "uni_admin")).token;
    expect((await call("GET", `/v1/invoices/${invoiceId}`, { token: theirAdmin, uni: elsewhere })).status).toBe(404);
    expect((await call("POST", `/v1/invoices/${invoiceId}/payments`, { token: theirAdmin, uni: elsewhere, body: { amountSen: 1, method: "cash" } })).status).toBe(404);
  });
});

describe("office payments", () => {
  test("part payments add up, and the last one confirms the booking", async () => {
    const { student, booking, invoiceId } = await book("Paula");
    const first = await pay(invoiceId, { amountSen: 10_050, method: "bank_transfer", reference: "  TRX-1 ", paidOn: isoDay(-2) });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      status: "partially_paid",
      paidSen: 10_050,
      balanceSen: 24_950,
      booking: { status: "pending_payment" },
      payments: [{ amountSen: 10_050, method: "bank_transfer", reference: "TRX-1", paidOn: isoDay(-2), recordedBy: { name: "Ana Admin" }, voidedAt: null }],
    });
    const note = await Notification.findOne({ where: { userId: student.id, type: "payment.recorded" } });
    expect([note!.title, note!.body]).toEqual(["We've received your payment of RM 100.50", "RM 249.50 is left to pay on INV-000007."]);

    const tooMuch = await pay(invoiceId, { amountSen: 24_951 });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error.fields.amountSen).toBe("Only RM 249.50 is left to pay.");

    const last = await pay(invoiceId, { amountSen: 24_950 });
    expect(last.body.data).toMatchObject({ status: "paid", balanceSen: 0, booking: { status: "confirmed" } });
    expect(last.body.data.payments.map((p: any) => p.amountSen)).toEqual([10_050, 24_950]);
    expect(last.body.data.payments[1].paidOn).toBe(isoDay(0));
    expect(await notified(student, "booking.confirmed")).toBe(1);
    expect((await pay(invoiceId, { amountSen: 1 })).body.error.code).toBe("INVOICE_PAID");
    expect(await AuditLog.count({ where: { universityId: uni, action: "booking.confirmed", entityId: booking.id } })).toBe(1);
  });

  test("bad amounts, methods and dates are refused, and only admins record payments", async () => {
    const { student, invoiceId } = await book("Bea");
    for (const body of [{ amountSen: 0 }, { amountSen: -5 }, { amountSen: 10.5 }, { amountSen: 100, method: "iou" }]) {
      expect((await pay(invoiceId, body)).status).toBe(400);
    }
    for (const paidOn of [isoDay(1), "2026-02-30"]) {
      const res = await pay(invoiceId, { amountSen: 100, paidOn });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.paidOn).toBeDefined();
    }
    for (const token of [student.token, manager]) expect((await pay(invoiceId, { amountSen: 100 }, token)).status).toBe(403);
    expect((await pay(crypto.randomUUID(), { amountSen: 100 })).status).toBe(404);
  });

  test("two people recording the full amount at once only takes it once", async () => {
    const { invoiceId } = await book("Dora");
    const results = await Promise.all([pay(invoiceId, { amountSen: 35_000 }), pay(invoiceId, { amountSen: 35_000 })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const after = await call("GET", `/v1/invoices/${invoiceId}`, { token: admin, uni });
    expect(after.body.data).toMatchObject({ paidSen: 35_000, payments: [{ amountSen: 35_000 }] });
  });
});

describe("voiding payments", () => {
  test("the amount is owed again and a confirmed booking waits for payment", async () => {
    const { student, booking, invoiceId } = await book("Uma");
    const paid = await pay(invoiceId, { amountSen: 35_000 });
    const paymentId = paid.body.data.payments[0].id;
    expect((await voidPayment(paymentId, "  ")).status).toBe(400);
    expect((await voidPayment(paymentId, "x", manager)).status).toBe(403);

    const res = await voidPayment(paymentId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "unpaid", paidSen: 0, balanceSen: 35_000, booking: { status: "pending_payment" } });
    expect(res.body.data.payments[0]).toMatchObject({ id: paymentId, voidReason: "Typed the wrong amount" });
    expect((await bookingOf(booking.id)).confirmedAt).toBeNull();
    expect(await notified(student, "payment.voided")).toBe(1);
    expect((await voidPayment(paymentId)).body.error.code).toBe("PAYMENT_VOIDED");

    // Recorded again correctly, it's confirmed again
    expect((await pay(invoiceId, { amountSen: 35_000 })).body.data).toMatchObject({ status: "paid", booking: { status: "confirmed" } });
  });

  test("a student who has moved in stays checked in", async () => {
    const { booking, invoiceId } = await book("Mia");
    const paid = await pay(invoiceId, { amountSen: 35_000, method: "cheque" });
    expect((await call("POST", `/v1/bookings/${booking.id}/check-in`, { token: manager, uni })).status).toBe(200);
    const res = await voidPayment(paid.body.data.payments[0].id, "Cheque bounced");
    expect(res.body.data).toMatchObject({ status: "unpaid", booking: { status: "checked_in" } });
    // She can still settle it
    expect((await pay(invoiceId, { amountSen: 35_000 })).body.data).toMatchObject({ status: "paid", booking: { status: "checked_in" } });
  });
});

describe("cancelling a booking", () => {
  test("voids the invoice, keeps the money received on it, and takes no more", async () => {
    const { booking, invoiceId } = await book("Cara");
    const paid = await pay(invoiceId, { amountSen: 5_000 });
    const cancelled = await call("POST", `/v1/bookings/${booking.id}/cancel`, { token: admin, uni, body: { reason: "Left the university" } });
    expect(cancelled.body.data).toMatchObject({ status: "cancelled", invoice: { status: "void", paidSen: 5_000, balanceSen: 0 } });
    expect((await pay(invoiceId, { amountSen: 100 })).body.error.code).toBe("INVOICE_VOID");

    // A mistaken payment can still be taken off, and nothing comes back to life
    const res = await voidPayment(paid.body.data.payments[0].id);
    expect(res.body.data).toMatchObject({ status: "void", paidSen: 0, booking: { status: "cancelled" } });
    expect((await Booking.findByPk(booking.id))!.status).toBe("cancelled");
  });
});
