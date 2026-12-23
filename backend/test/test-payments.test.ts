import { beforeAll, expect, test } from "bun:test";
import { Application, ApplicationWindow, Block, Offer, Payment, Property, Room, RoomType, University } from "../src/models";
import { call, createStaff, createStudent } from "./helpers";

// The pretend online payment, in a university of its own.

const DAY = 24 * 60 * 60 * 1000;
let uni: string;
let admin: string;
let student: Awaited<ReturnType<typeof createStudent>>;
let invoiceId: string;

const testPay = (id: string, token: string) => call("POST", `/v1/invoices/${id}/test-payment`, { token, uni });

beforeAll(async () => {
  uni = (await University.create({ slug: `testpay-${crypto.randomUUID().slice(0, 8)}`, name: "Test Pay University" })).id;
  const hall = await Property.create({ universityId: uni, name: "Pretend Hall", address: "1 Fake Road", ownershipType: "owned" });
  const block = await Block.create({ universityId: uni, propertyId: hall.id, name: "Block F", genderRestriction: "mixed" });
  const type = await RoomType.create({ universityId: uni, name: "Single", capacity: 1, basePriceSen: 65_000, billingPeriod: "month" });
  const room = await Room.create({ universityId: uni, blockId: block.id, roomTypeId: type.id, number: "F-1" });
  admin = (await createStaff(uni, "Tia Admin", "uni_admin")).token;
  student = await createStudent(uni, "Tess", { gender: "female" });
  const window = await ApplicationWindow.create({
    universityId: uni, name: "Pretend", opensAt: new Date(Date.now() - DAY), closesAt: new Date(Date.now() + DAY), tenancyStart: "2027-03-01", tenancyEnd: "2027-07-31",
    status: "open", depositSen: 30_000, reservationFeeSen: 5_000,
  });
  const application = await Application.create({ universityId: uni, windowId: window.id, studentId: student.id, status: "approved", preferences: [] });
  const offer = await Offer.create({ universityId: uni, applicationId: application.id, roomId: room.id, expiresAt: new Date(Date.now() + DAY) });
  invoiceId = (await call("POST", `/v1/offers/${offer.id}/accept`, { token: student.token, uni })).body.data.invoice.id;
});

test("only the student it belongs to can use it, and the office can't record one", async () => {
  const other = await createStudent(uni, "Other", { gender: "female" });
  expect((await testPay(invoiceId, other.token)).status).toBe(404);
  expect((await testPay(invoiceId, admin)).status).toBe(403);
  const office = await call("POST", `/v1/invoices/${invoiceId}/payments`, { token: admin, uni, body: { amountSen: 100, method: "test" } });
  expect(office.status).toBe(400);
  expect(await Payment.count({ where: { invoiceId } })).toBe(0);
});

test("it pays what's left, marked as a test, and confirms the booking once", async () => {
  await call("POST", `/v1/invoices/${invoiceId}/payments`, { token: admin, uni, body: { amountSen: 10_000, method: "cash" } });
  expect((await call("GET", `/v1/invoices/${invoiceId}`, { token: student.token, uni })).body.data.canPayOnline).toBe(true);

  // Pressing the button twice pays once
  const both = await Promise.all([testPay(invoiceId, student.token), testPay(invoiceId, student.token)]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  const paid = both.find((r) => r.status === 201)!.body.data;
  expect(paid).toMatchObject({ status: "paid", balanceSen: 0, canPayOnline: false, booking: { status: "confirmed" } });
  expect(paid.payments[1]).toMatchObject({ method: "test", amountSen: 25_000, reference: expect.stringMatching(/^TEST-[0-9A-F]{8}$/) });
  expect(paid.payments).toHaveLength(2);
});
