import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { addDays, daysBetween, endOfMonth, monthName, todayIn } from "../src/lib/dates";
import { sentMail } from "../src/lib/mailer";
import { Application, ApplicationWindow, Block, Booking, Invoice, Notification, Offer, Property, Room, RoomType, University, User } from "../src/models";
import { runPaymentDeadlines } from "../src/modules/payments/deadlines";
import { firstRentOn, periodName, rentFrom, runRent } from "../src/modules/payments/rent";
import { call, createStaff, createStudent } from "./helpers";

// Runs in a university of its own. Time moves by telling the job what day it is.

// Some tests bill months of rent, for every booking the other test files made too
setDefaultTimeout(30_000);

let uni: string;
let admin: string;
let manager: string;
let blockId: string;
let monthly: string; // RM 620 a month
let semester: string; // RM 2,500 a semester

const DAY = 24 * 60 * 60 * 1000;
const TZ = "Asia/Kuala_Lumpur";
/** Noon in Malaysia on a date. */
const on = (date: string) => new Date(`${date}T04:00:00Z`);

interface Options { roomTypeId?: string; start?: string; end?: string; depositSen?: number; priceOverrideSen?: number }

/** A student who accepted an offer today. With no deposit, their booking is confirmed at once. */
async function book(name: string, o: Options = {}) {
  const window = await ApplicationWindow.create({
    universityId: uni, name: `Window ${name}`, opensAt: new Date(Date.now() - DAY), closesAt: new Date(Date.now() + DAY), status: "open",
    tenancyStart: o.start ?? "2027-03-15", tenancyEnd: o.end ?? "2027-06-10", depositSen: o.depositSen ?? 0,
  });
  const student = await createStudent(uni, name, { gender: "female" });
  const room = await Room.create({ universityId: uni, blockId, roomTypeId: o.roomTypeId ?? monthly, number: `T-${name}`, priceOverrideSen: o.priceOverrideSen });
  const application = await Application.create({ universityId: uni, windowId: window.id, studentId: student.id, status: "approved", preferences: [] });
  const offer = await Offer.create({ universityId: uni, applicationId: application.id, roomId: room.id, expiresAt: new Date(Date.now() + DAY) });
  const res = await call("POST", `/v1/offers/${offer.id}/accept`, { token: student.token, uni });
  expect(res.status).toBe(201);
  const email = (await User.findByPk(student.id))!.email;
  return { student, email, roomId: room.id, id: res.body.data.id as string, booking: res.body.data };
}
type Booked = Awaited<ReturnType<typeof book>>;

const rentOf = (b: Booked) => Invoice.findAll({ where: { bookingId: b.id, kind: "rent" }, order: [["periodStart", "ASC"]] });
const brief = async (b: Booked) => (await rentOf(b)).map((i) => [i.periodStart, i.periodEnd, i.totalSen, i.dueOn, i.status]);
const told = (b: Booked, type: string) => Notification.count({ where: { userId: b.student.id, type } });
const mailTo = (b: Booked) => sentMail.filter((m) => m.to === b.email).map((m) => m.subject);
const pay = (id: string, amountSen: number) => call("POST", `/v1/invoices/${id}/payments`, { token: admin, uni, body: { amountSen, method: "cash" } });
const act = (b: Booked, action: string, body?: unknown) => call("POST", `/v1/bookings/${b.id}/${action}`, { token: admin, uni, body });
const statusOf = async (b: Booked) => (await Booking.findByPk(b.id))!.status;

beforeAll(async () => {
  uni = (await University.create({ slug: `rent-${crypto.randomUUID().slice(0, 8)}`, name: "Rent Test University" })).id;
  const hall = await Property.create({ universityId: uni, name: "Rent Hall", address: "1 Month Road", ownershipType: "owned" });
  blockId = (await Block.create({ universityId: uni, propertyId: hall.id, name: "Block M", genderRestriction: "mixed" })).id;
  monthly = (await RoomType.create({ universityId: uni, name: "Monthly", capacity: 1, basePriceSen: 62_000, billingPeriod: "month" })).id;
  semester = (await RoomType.create({ universityId: uni, name: "Semester", capacity: 1, basePriceSen: 250_000, billingPeriod: "semester" })).id;
  admin = (await createStaff(uni, "Rae Admin", "uni_admin")).token;
  manager = (await createStaff(uni, "Rob Manager", "property_manager", [hall.id])).token;
});

describe("what a period costs", () => {
  const b = { rentSen: 62_000, rentPeriod: "month" as const, startDate: "2027-03-15", endDate: "2027-06-10" };
  test("whole months cost the full price, part months are charged by the day", () => {
    expect(rentFrom(b, "2027-03-15")).toEqual({ start: "2027-03-15", end: "2027-03-31", amountSen: 34_000, next: "2027-04-01" }); // 17 of 31 days
    expect(rentFrom(b, "2027-04-01")).toEqual({ start: "2027-04-01", end: "2027-04-30", amountSen: 62_000, next: "2027-05-01" });
    expect(rentFrom(b, "2027-06-01")).toEqual({ start: "2027-06-01", end: "2027-06-10", amountSen: 20_667, next: null }); // 10 of 30, rounded
  });
  test("a tenancy inside one month, or ending on a month's last day, stops there", () => {
    expect(rentFrom({ ...b, startDate: "2028-02-10", endDate: "2028-02-12" }, "2028-02-10")).toMatchObject({ amountSen: Math.round((62_000 * 3) / 29), next: null });
    expect(rentFrom({ ...b, endDate: "2027-04-30" }, "2027-04-01").next).toBeNull();
  });
  test("starts with the tenancy, or today if it's under way", () => {
    const rent = { rentSen: 1, rentPeriod: "month" as const };
    const tenancy = { start: "2027-03-15", end: "2027-06-10" };
    expect(firstRentOn(rent, tenancy, "2027-01-01")).toBe("2027-03-15");
    expect(firstRentOn(rent, tenancy, "2027-04-20")).toBe("2027-04-20");
    expect(firstRentOn(rent, tenancy, "2027-06-11")).toBeNull();
    expect(firstRentOn({ ...rent, rentSen: 0 }, tenancy, "2027-01-01")).toBeNull();
    expect(firstRentOn({ ...rent, rentPeriod: "semester" }, tenancy, "2027-04-20")).toBe("2027-03-15");
  });
  test("periods read naturally", () => {
    expect(periodName("2027-04-01", "2027-04-30")).toBe("April 2027");
    expect(periodName("2027-04-01", "2027-04-29")).toBe("1 April 2027 to 29 April 2027");
  });
});

describe("rent invoices", () => {
  test("each month is billed a week before it starts, once, until the tenancy ends", async () => {
    const b = await book("Mia");
    expect(b.booking).toMatchObject({ status: "confirmed", rentSen: 62_000, rentPeriod: "month", nextRentOn: "2027-03-15", invoice: null });
    await runRent(on("2027-03-07"));
    expect(await brief(b)).toEqual([]);

    await Promise.all([runRent(on("2027-03-08")), runRent(on("2027-03-08"))]);
    await runRent(on("2027-03-24"));
    expect(await brief(b)).toEqual([["2027-03-15", "2027-03-31", 34_000, "2027-03-15", "unpaid"]]);
    expect(mailTo(b)[0]).toBe("Rent for 15 March 2027 to 31 March 2027: RM 340.00");

    await runRent(on("2027-03-25"));
    await runRent(on("2027-04-24"));
    await runRent(on("2027-05-25"));
    await runRent(on("2027-09-01"));
    expect((await brief(b)).map((r) => r.slice(0, 4))).toEqual([
      ["2027-03-15", "2027-03-31", 34_000, "2027-03-15"],
      ["2027-04-01", "2027-04-30", 62_000, "2027-04-01"],
      ["2027-05-01", "2027-05-31", 62_000, "2027-05-01"],
      ["2027-06-01", "2027-06-10", 20_667, "2027-06-01"],
    ]);
    expect((await Booking.findByPk(b.id))!.nextRentOn).toBeNull();
    expect(await told(b, "invoice.created")).toBe(4);
  });

  test("a price change after accepting doesn't change the rent", async () => {
    const b = await book("Fix", { priceOverrideSen: 50_000 });
    await Room.update({ priceOverrideSen: 99_000 }, { where: { id: b.roomId } });
    await runRent(on("2027-03-25"));
    expect((await rentOf(b)).map((i) => i.totalSen)).toEqual([Math.round((50_000 * 17) / 31), 50_000]);
  });

  test("semester rooms get one invoice for the whole price", async () => {
    const b = await book("Sem", { roomTypeId: semester });
    await runRent(on("2027-03-08"));
    await runRent(on("2027-05-25"));
    expect((await brief(b)).map((r) => r.slice(0, 4))).toEqual([["2027-03-15", "2027-06-10", 250_000, "2027-03-15"]]);
  });

  test("late billing still leaves a week to pay", async () => {
    const b = await book("Late");
    await runRent(on("2027-04-10"));
    expect((await rentOf(b)).map((i) => i.dueOn)).toEqual(["2027-04-17", "2027-04-17"]);
  });

  test("nothing is billed until the deposit is paid, and paying rent doesn't confirm a booking", async () => {
    const b = await book("Wait", { depositSen: 30_000 });
    await runRent(on("2027-03-08"));
    expect(await brief(b)).toEqual([]);
    const deposit = await pay(b.booking.invoice.id, 30_000);
    await runRent(on("2027-03-08"));
    const [rent] = await rentOf(b);
    expect((await pay(rent!.id, 34_000)).body.data).toMatchObject({ status: "paid", kind: "rent", items: [{ kind: "rent", amountSen: 34_000 }] });

    // Voiding rent leaves the booking alone
    const paid = await call("GET", `/v1/invoices/${rent!.id}`, { token: admin, uni });
    await call("POST", `/v1/payments/${paid.body.data.payments[0].id}/void`, { token: admin, uni, body: { reason: "Bounced" } });
    expect(await statusOf(b)).toBe("confirmed");

    // Voiding the deposit doesn't; but with rent paid, the booking isn't cancelled automatically
    await pay(rent!.id, 34_000);
    await call("POST", `/v1/payments/${deposit.body.data.payments[0].id}/void`, { token: admin, uni, body: { reason: "Bounced" } });
    expect(await statusOf(b)).toBe("pending_payment");
    for (const day of [2, 30, 31]) await runPaymentDeadlines(new Date(Date.now() + day * DAY));
    expect(await statusOf(b)).toBe("pending_payment");
  });
});

test("unpaid rent gets one reminder and one overdue message, and never cancels", async () => {
  const b = await book("Owe");
  await runRent(on("2027-03-08"));
  await runRent(on("2027-03-12"));
  expect(await told(b, "invoice.reminder")).toBe(0);
  await runRent(on("2027-03-13"));
  await runRent(on("2027-03-15"));
  expect([await told(b, "invoice.reminder"), await told(b, "invoice.overdue")]).toEqual([1, 0]);
  await Promise.all([runRent(on("2027-03-16")), runRent(on("2027-03-16"))]);
  await runRent(on("2027-03-20"));
  await runPaymentDeadlines(on("2027-03-20"));
  expect([await told(b, "invoice.reminder"), await told(b, "invoice.overdue")]).toEqual([1, 1]);
  expect(await statusOf(b)).toBe("confirmed");
  expect(mailTo(b).slice(1)).toEqual(["Pay RM 340.00 rent by 15 March 2027", "Your rent for 15 March 2027 to 31 March 2027 is overdue"]);

  // More time means being told again before and after the new date
  const [rent] = await rentOf(b);
  expect((await call("PATCH", `/v1/invoices/${rent!.id}`, { token: admin, uni, body: { dueOn: "2027-08-30" } })).status).toBe(200);
  expect((await call("PATCH", `/v1/invoices/${rent!.id}`, { token: admin, uni, body: { dueOn: "2027-09-09" } })).status).toBe(400); // over 90 days past the end
  await runRent(on("2027-08-28"));
  await runRent(on("2027-08-31"));
  expect(await Notification.count({ where: { userId: b.student.id, type: "invoice.overdue", title: "Your rent for 15 March 2027 to 31 March 2027 is overdue" } })).toBe(2);
});

test("checking out stops rent: months already started stay owed, later ones are voided", async () => {
  const today = todayIn(TZ);
  const thisMonth = `${today.slice(0, 7)}-01`;
  const start = `${addDays(thisMonth, -1).slice(0, 7)}-01`;
  const b = await book("Leave", { start, end: addDays(today, 200) });
  // As if they'd booked before the tenancy began
  await Booking.update({ nextRentOn: start }, { where: { id: b.id } });
  expect((await act(b, "check-in")).status).toBe(200);
  await runRent(new Date(Date.now() + 31 * DAY));
  const before = await rentOf(b);
  expect(before.length).toBeGreaterThanOrEqual(3);

  const out = await act(b, "check-out");
  expect(out.body.data).toMatchObject({ status: "checked_out", nextRentOn: null });
  const after = await rentOf(b);
  expect(after.map((i) => i.status)).toEqual(after.map((i) => (i.periodStart! > today ? "void" : "unpaid")));
  expect(after.filter((i) => i.status === "unpaid").map((i) => i.periodStart)).toEqual([start, thisMonth]);
  await runRent(new Date(Date.now() + 100 * DAY));
  expect(await rentOf(b)).toHaveLength(before.length);
  // What's owed can still be paid after leaving
  expect((await pay(after[0]!.id, after[0]!.totalSen)).body.data.status).toBe("paid");
  expect((await pay(after.at(-1)!.id, 100)).body.error.code).toBe("INVOICE_VOID");
});

test("cancelling a booking voids its rent and bills no more", async () => {
  const b = await book("Quit", { depositSen: 10_000 });
  await pay(b.booking.invoice.id, 10_000);
  await runRent(on("2027-03-08"));
  expect((await act(b, "cancel", { reason: "Changed university" })).status).toBe(200);
  await runRent(on("2027-05-25"));
  expect((await Invoice.findAll({ where: { bookingId: b.id } })).map((i) => i.status)).toEqual(["void", "void"]);
});

test("a tenancy already under way is billed from today", async () => {
  const today = todayIn(TZ);
  const b = await book("Join", { start: addDays(today, -40), end: addDays(today, 100) });
  await runRent();
  const [first] = await rentOf(b);
  const last = endOfMonth(today);
  expect(first).toMatchObject({ periodStart: today, periodEnd: last, dueOn: addDays(today, 7) });
  expect(first!.totalSen).toBe(Math.round((62_000 * (daysBetween(today, last) + 1)) / Number(last.slice(8))));
  expect(monthName(today)).toMatch(/^\w+ \d{4}$/);
});

test("lists filter by kind and booking; a booking's own invoice is still its deposit", async () => {
  const b = await book("List", { depositSen: 10_000 });
  await pay(b.booking.invoice.id, 10_000);
  await runRent(on("2027-03-25"));
  const list = async (q: string) => (await call("GET", `/v1/invoices?bookingId=${b.id}${q}&sort=dueOn`, { token: manager, uni })).body.data.map((i: any) => i.kind);
  expect(await list("")).toEqual(["booking", "rent", "rent"]);
  expect(await list("&kind=rent")).toEqual(["rent", "rent"]);
  const mine = await call("GET", "/v1/bookings/mine", { token: b.student.token, uni });
  expect(mine.body.data).toHaveLength(1);
  expect(mine.body.data[0].invoice).toMatchObject({ id: b.booking.invoice.id, kind: "booking", periodStart: null });
  const all = await call("GET", "/v1/bookings?q=list", { token: admin, uni });
  expect(all.body).toMatchObject({ page: { total: 1 }, data: [{ invoice: { kind: "booking" } }] });
});
