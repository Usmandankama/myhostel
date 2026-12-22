import { beforeAll, describe, expect, test } from "bun:test";
import { Block, HeadLease, Notification, Offer, Property, Room, RoomType, University } from "../src/models";
import { call, createStaff, createStudent } from "./helpers";

// Runs in a university of its own, so nothing here changes what other test files see.

type Student = Awaited<ReturnType<typeof createStudent>>;

let demo: string;
let admin: string;
let manager: string;
let hall: string; // owned: Block F (female) and Block M (male)
let shortLease: string; // leased, lease ends before the tenancy does
let single: string;
let twin: string;
const rooms: Record<string, string> = {};
let windowId: string;
let alice: Student, bella: Student, carl: Student, dina: Student, eve: Student, fay: Student;
const applications: Record<string, string> = {};

const HOUR = 60 * 60 * 1000;
const offerBody = (who: string, room: string) => ({ applicationId: applications[who], roomId: rooms[room] });

/** Creates, submits and (unless told otherwise) approves an application for a student. */
async function applyAndApprove(name: string, s: Student, preferences: unknown[], approve = true) {
  const created = await call("POST", "/v1/applications", { token: s.token, uni: demo, body: { windowId, preferences } });
  expect(created.status).toBe(201);
  applications[name] = created.body.data.id;
  expect((await call("POST", `/v1/applications/${applications[name]}/submit`, { token: s.token, uni: demo })).status).toBe(200);
  if (approve) {
    const approved = await call("POST", `/v1/applications/${applications[name]}/approve`, { token: admin, uni: demo, body: {} });
    expect(approved.status).toBe(200);
  }
}

beforeAll(async () => {
  demo = (await University.create({ slug: `bookings-${crypto.randomUUID().slice(0, 8)}`, name: "Bookings Test University" })).id;
  admin = (await createStaff(demo, "Hana Housing", "uni_admin")).token;
  const [singleType, twinType] = await RoomType.bulkCreate([
    { universityId: demo, name: "Single en-suite", capacity: 1, basePriceSen: 65_000, billingPeriod: "month" },
    { universityId: demo, name: "Twin shared", capacity: 2, basePriceSen: 120_000, billingPeriod: "semester" },
  ]);
  single = singleType!.id;
  twin = twinType!.id;

  const hallRow = await Property.create({ universityId: demo, name: "Test Hall", address: "1 Test Road", ownershipType: "owned" });
  hall = hallRow.id;
  const [f, m] = await Block.bulkCreate([
    { universityId: demo, propertyId: hall, name: "Block F", genderRestriction: "female" },
    { universityId: demo, propertyId: hall, name: "Block M", genderRestriction: "male" },
  ]);
  const leased = await Property.create({ universityId: demo, name: "Short Lease Tower", address: "2 Test Road", ownershipType: "leased" });
  shortLease = leased.id;
  await HeadLease.create({
    universityId: demo,
    propertyId: shortLease,
    landlordName: "Landlord",
    startDate: "2026-01-01",
    endDate: "2027-05-31",
    monthlyRentSen: 100_000,
  });
  const s = await Block.create({ universityId: demo, propertyId: shortLease, name: "Tower S", genderRestriction: "mixed" });

  for (const [number, blockId, roomTypeId] of [
    ["F-1", f!.id, twin],
    ["F-2", f!.id, single],
    ["F-3", f!.id, single],
    ["M-1", m!.id, single],
    ["S-1", s.id, single],
  ] as const) {
    rooms[number] = (await Room.create({ universityId: demo, blockId, roomTypeId, number })).id;
  }
  await Room.update({ status: "maintenance" }, { where: { id: rooms["F-3"] } });
  // Runs Short Lease Tower, not Test Hall
  manager = (await createStaff(demo, "Pak Manager", "property_manager", [shortLease])).token;

  alice = await createStudent(demo, "Alice", { gender: "female" });
  bella = await createStudent(demo, "Bella", { gender: "female" });
  carl = await createStudent(demo, "Carl", { gender: "male" });
  dina = await createStudent(demo, "Dina", { gender: "female", verified: false });
  eve = await createStudent(demo, "Eve");
  fay = await createStudent(demo, "Fay", { gender: "female" });
});

describe("application windows", () => {
  test("admins create drafts; students only see open windows", async () => {
    const bad = await call("POST", "/v1/application-windows", {
      token: admin,
      uni: demo,
      body: { name: "Bad", opensAt: "2027-01-02T00:00:00Z", closesAt: "2027-01-01T00:00:00Z", tenancyStart: "2027-03-01", tenancyEnd: "2027-02-01" },
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(["closesAt", "tenancyEnd"]);

    const created = await call("POST", "/v1/application-windows", {
      token: admin,
      uni: demo,
      body: {
        name: "Test intake",
        opensAt: new Date(Date.now() - HOUR).toISOString(),
        closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
        tenancyStart: "2027-03-01",
        tenancyEnd: "2027-07-31",
        offerExpiryHours: 48,
        depositSen: 30_000,
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: "draft", acceptingApplications: false, offerExpiryHours: 48, reservationFeeSen: 0 });
    windowId = created.body.data.id;

    const { name, opensAt, closesAt, tenancyStart, tenancyEnd } = created.body.data;
    const dup = await call("POST", "/v1/application-windows", {
      token: admin,
      uni: demo,
      body: { name: name.toUpperCase(), opensAt, closesAt, tenancyStart, tenancyEnd },
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.fields.name).toBeDefined();

    expect((await call("GET", `/v1/application-windows/${windowId}`, { token: alice.token, uni: demo })).status).toBe(404);
    const opened = await call("POST", `/v1/application-windows/${windowId}/open`, { token: admin, uni: demo });
    expect(opened.body.data).toMatchObject({ status: "open", acceptingApplications: true });

    const list = await call("GET", "/v1/application-windows?status=draft", { token: alice.token, uni: demo });
    expect(list.body.data.map((w: any) => w.name)).toEqual(["Test intake"]);

    // Validation runs before the role check, so try an action with no body
    expect((await call("POST", `/v1/application-windows/${windowId}/close`, { token: alice.token, uni: demo })).status).toBe(403);
  });
});

describe("applications", () => {
  test("a student drafts, edits and submits one application per window", async () => {
    const prefs = [
      { propertyId: hall, roomTypeId: twin },
      { propertyId: hall, roomTypeId: single },
    ];
    const notOffered = await call("POST", "/v1/applications", {
      token: alice.token,
      uni: demo,
      body: { windowId, preferences: [{ propertyId: shortLease, roomTypeId: twin }] },
    });
    expect(notOffered.status).toBe(400);
    expect(notOffered.body.error.fields["preferences.0"]).toBeDefined();

    const created = await call("POST", "/v1/applications", { token: alice.token, uni: demo, body: { windowId, preferences: [prefs[0]] } });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: "draft", student: { name: "Alice", verified: true } });
    applications.alice = created.body.data.id;

    const again = await call("POST", "/v1/applications", { token: alice.token, uni: demo, body: { windowId } });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_APPLIED");

    const edited = await call("PATCH", `/v1/applications/${applications.alice}`, { token: alice.token, uni: demo, body: { preferences: prefs } });
    expect(edited.status).toBe(200);
    expect(edited.body.data.preferences).toEqual([
      { rank: 1, property: { id: hall, name: "Test Hall" }, roomType: { id: twin, name: "Twin shared" } },
      { rank: 2, property: { id: hall, name: "Test Hall" }, roomType: { id: single, name: "Single en-suite" } },
    ]);

    // Someone else's application is not found
    expect((await call("PATCH", `/v1/applications/${applications.alice}`, { token: bella.token, uni: demo, body: { preferences: [] } })).status).toBe(404);

    const submitted = await call("POST", `/v1/applications/${applications.alice}/submit`, { token: alice.token, uni: demo });
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.status).toBe("submitted");
    expect(submitted.body.data.submittedAt).not.toBeNull();

    const locked = await call("PATCH", `/v1/applications/${applications.alice}`, { token: alice.token, uni: demo, body: { preferences: prefs } });
    expect(locked.body.error.code).toBe("APPLICATION_LOCKED");

    const mine = await call("GET", "/v1/applications/mine", { token: alice.token, uni: demo });
    expect(mine.body.data.map((a: any) => a.id)).toEqual([applications.alice]);
  });

  test("submitting needs a student profile and at least one preference", async () => {
    const created = await call("POST", "/v1/applications", { token: eve.token, uni: demo, body: { windowId } });
    const id = created.body.data.id;
    const empty = await call("POST", `/v1/applications/${id}/submit`, { token: eve.token, uni: demo });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields.preferences).toBeDefined();
    await call("PATCH", `/v1/applications/${id}`, { token: eve.token, uni: demo, body: { preferences: [{ propertyId: hall, roomTypeId: single }] } });
    const noProfile = await call("POST", `/v1/applications/${id}/submit`, { token: eve.token, uni: demo });
    expect(noProfile.status).toBe(409);
    expect(noProfile.body.error.code).toBe("PROFILE_INCOMPLETE");
  });

  test("the review queue leaves drafts out, and approving needs a verified student", async () => {
    await applyAndApprove("dina", dina, [{ propertyId: hall, roomTypeId: single }], false);
    const queue = await call("GET", `/v1/applications?windowId=${windowId}`, { token: admin, uni: demo });
    expect(queue.status).toBe(200);
    const names = queue.body.data.map((a: any) => a.student.name);
    expect(names).toEqual(["Alice", "Dina"]); // Eve's is still a draft
    expect((await call("GET", `/v1/applications?windowId=${windowId}&q=dina`, { token: admin, uni: demo })).body.page.total).toBe(1);
    expect((await call("GET", "/v1/applications", { token: manager, uni: demo })).status).toBe(403);

    const unverified = await call("POST", `/v1/applications/${applications.dina}/approve`, { token: admin, uni: demo, body: {} });
    expect(unverified.status).toBe(409);
    expect(unverified.body.error.code).toBe("STUDENT_NOT_VERIFIED");

    expect((await call("POST", `/v1/applications/${applications.dina}/reject`, { token: admin, uni: demo, body: { note: "  " } })).status).toBe(400);
    const rejected = await call("POST", `/v1/applications/${applications.dina}/reject`, {
      token: admin,
      uni: demo,
      body: { note: "Please verify your enrolment first." },
    });
    expect(rejected.body.data).toMatchObject({ status: "rejected", reviewNote: "Please verify your enrolment first.", reviewer: { name: "Hana Housing" } });
    expect(await Notification.count({ where: { userId: dina.id, type: "application.rejected" } })).toBe(1);

    const again = await call("POST", `/v1/applications/${applications.dina}/approve`, { token: admin, uni: demo, body: {} });
    expect(again.body.error.code).toBe("APPLICATION_NOT_PENDING");

    const approved = await call("POST", `/v1/applications/${applications.alice}/approve`, { token: admin, uni: demo, body: { note: "Welcome" } });
    expect(approved.body.data.status).toBe("approved");
  });
});

describe("offers", () => {
  test("room options follow the student's preferences, gender and the lease", async () => {
    const options = await call("GET", `/v1/applications/${applications.alice}/rooms`, { token: admin, uni: demo });
    expect(options.status).toBe(200);
    expect(options.body.data.map((o: any) => [o.room.number, o.preferenceRank, o.freeBeds])).toEqual([
      ["F-1", 1, 2],
      ["F-2", 2, 1],
    ]);
    const all = await call("GET", `/v1/applications/${applications.alice}/rooms?all=true&propertyId=${hall}`, { token: admin, uni: demo });
    // Not M-1 (male block), F-3 (maintenance) or anything in Short Lease Tower
    expect(all.body.data.map((o: any) => o.room.number)).toEqual(["F-1", "F-2"]);
  });

  test("offers are refused for the wrong gender, a short lease or a room out of use", async () => {
    for (const [room, code] of [
      ["M-1", "GENDER_MISMATCH"],
      ["S-1", "LEASE_ENDS_TOO_SOON"],
      ["F-3", "ROOM_UNAVAILABLE"],
    ] as const) {
      const res = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("alice", room) });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe(code);
    }
    const notApproved = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("dina", "F-2") });
    expect(notApproved.body.error.code).toBe("APPLICATION_NOT_APPROVED");
  });

  test("a twin room takes two offers, and a third has to wait for a bed", async () => {
    const first = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("alice", "F-1") });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ status: "pending", room: { number: "F-1" }, window: { depositSen: 30_000 }, bookingId: null });
    const expiresIn = new Date(first.body.data.expiresAt).getTime() - Date.now();
    expect(Math.abs(expiresIn - 48 * HOUR)).toBeLessThan(60_000);
    expect(await Notification.count({ where: { userId: alice.id, type: "offer.created" } })).toBe(1);

    const second = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("alice", "F-2") });
    expect(second.body.error.code).toBe("OFFER_PENDING");

    await applyAndApprove("bella", bella, [{ propertyId: hall, roomTypeId: twin }]);
    await applyAndApprove("fay", fay, [{ propertyId: hall, roomTypeId: twin }]);
    expect((await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("bella", "F-1") })).status).toBe(201);
    const full = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("fay", "F-1") });
    expect(full.body.error.code).toBe("ROOM_UNAVAILABLE");
    const faysOptions = await call("GET", `/v1/applications/${applications.fay}/rooms?all=true`, { token: admin, uni: demo });
    expect(faysOptions.body.data.map((o: any) => o.room.number)).not.toContain("F-1");

    // Bella declines, which frees the bed for Fay
    const bellas = await call("GET", "/v1/offers/mine", { token: bella.token, uni: demo });
    const declined = await call("POST", `/v1/offers/${bellas.body.data[0].id}/decline`, { token: bella.token, uni: demo });
    expect(declined.body.data.status).toBe("declined");
    expect((await call("POST", `/v1/offers/${bellas.body.data[0].id}/accept`, { token: bella.token, uni: demo })).body.error.code).toBe(
      "OFFER_NOT_PENDING",
    );
    expect((await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("fay", "F-1") })).status).toBe(201);
  });

  test("an expired offer can't be accepted and frees its bed", async () => {
    const fays = await call("GET", "/v1/offers/mine", { token: fay.token, uni: demo });
    const id = fays.body.data[0].id;
    await Offer.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id } });
    const res = await call("POST", `/v1/offers/${id}/accept`, { token: fay.token, uni: demo });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("OFFER_EXPIRED");
    const after = await call("GET", "/v1/offers/mine", { token: fay.token, uni: demo });
    expect(after.body.data[0].status).toBe("expired");
    expect((await Offer.findByPk(id))!.status).toBe("expired");
    // Someone else's offer is not found
    expect((await call("POST", `/v1/offers/${id}/decline`, { token: alice.token, uni: demo })).status).toBe(404);
  });

  test("accepting creates a booking waiting for payment", async () => {
    const offers = await call("GET", "/v1/offers/mine", { token: alice.token, uni: demo });
    const res = await call("POST", `/v1/offers/${offers.body.data[0].id}/accept`, { token: alice.token, uni: demo });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: "pending_payment",
      startDate: "2027-03-01",
      endDate: "2027-07-31",
      room: { number: "F-1", property: { name: "Test Hall" } },
      window: { id: windowId, name: "Test intake" },
      student: { id: alice.id },
    });
    applications.aliceBooking = res.body.data.id;

    const detail = await call("GET", `/v1/applications/${applications.alice}`, { token: alice.token, uni: demo });
    expect(detail.body.data.offers[0]).toMatchObject({ status: "accepted", bookingId: res.body.data.id });

    const withdraw = await call("POST", `/v1/applications/${applications.alice}/withdraw`, { token: alice.token, uni: demo });
    expect(withdraw.body.error.code).toBe("HAS_BOOKING");
  });
});

describe("bookings", () => {
  test("managers only see and run bookings in their own properties", async () => {
    const list = await call("GET", "/v1/bookings", { token: manager, uni: demo });
    expect(list.status).toBe(200);
    expect(list.body.data.map((b: any) => b.id)).not.toContain(applications.aliceBooking);
    expect((await call("GET", `/v1/bookings?propertyId=${hall}`, { token: manager, uni: demo })).status).toBe(403);
    expect((await call("GET", `/v1/bookings/${applications.aliceBooking}`, { token: manager, uni: demo })).status).toBe(404);
    const checkIn = await call("POST", `/v1/bookings/${applications.aliceBooking}/check-in`, { token: manager, uni: demo });
    expect(checkIn.body.error.code).toBe("PROPERTY_NOT_ALLOWED");

    const admins = await call("GET", `/v1/bookings?propertyId=${hall}&q=alice`, { token: admin, uni: demo });
    expect(admins.body.data.map((b: any) => b.id)).toEqual([applications.aliceBooking]);
  });

  test("pay, check in and check out, with the room's status following", async () => {
    const id = applications.aliceBooking;
    const early = await call("POST", `/v1/bookings/${id}/check-in`, { token: admin, uni: demo });
    expect(early.body.error.code).toBe("BOOKING_NOT_CONFIRMED");

    const { invoice } = (await call("GET", `/v1/bookings/${id}`, { token: admin, uni: demo })).body.data;
    expect(invoice.totalSen).toBe(30_000);
    const paid = await call("POST", `/v1/invoices/${invoice.id}/payments`, { token: admin, uni: demo, body: { amountSen: 30_000, method: "cash" } });
    expect(paid.status).toBe(201);
    const confirmed = await call("GET", `/v1/bookings/${id}`, { token: admin, uni: demo });
    expect(confirmed.body.data.status).toBe("confirmed");
    expect(confirmed.body.data.confirmedAt).not.toBeNull();

    const inRoom = await call("POST", `/v1/bookings/${id}/check-in`, { token: admin, uni: demo });
    expect(inRoom.body.data.status).toBe("checked_in");
    expect((await Room.findByPk(rooms["F-1"]))!.status).toBe("occupied");

    const cancel = await call("POST", `/v1/bookings/${id}/cancel`, { token: admin, uni: demo, body: { reason: "Test" } });
    expect(cancel.body.error.code).toBe("BOOKING_CHECKED_IN");

    const out = await call("POST", `/v1/bookings/${id}/check-out`, { token: admin, uni: demo });
    expect(out.body.data.status).toBe("checked_out");
    expect((await Room.findByPk(rooms["F-1"]))!.status).toBe("available");

    const mine = await call("GET", "/v1/bookings/mine", { token: alice.token, uni: demo });
    expect(mine.body.data.map((b: any) => [b.id, b.status])).toEqual([[id, "checked_out"]]);
    expect((await call("GET", `/v1/bookings/${id}`, { token: bella.token, uni: demo })).status).toBe(404);
  });

  test("cancelling a booking needs a reason and tells the student", async () => {
    // Bella's application is still approved after declining, so she can be offered another room
    const offer = await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("bella", "F-2") });
    expect(offer.status).toBe(201);
    const booking = await call("POST", `/v1/offers/${offer.body.data.id}/accept`, { token: bella.token, uni: demo });
    expect(booking.status).toBe(201);
    const id = booking.body.data.id;

    expect((await call("POST", `/v1/bookings/${id}/cancel`, { token: admin, uni: demo, body: { reason: "" } })).status).toBe(400);
    expect((await call("POST", `/v1/bookings/${id}/cancel`, { token: manager, uni: demo, body: { reason: "x" } })).status).toBe(403);
    const cancelled = await call("POST", `/v1/bookings/${id}/cancel`, { token: admin, uni: demo, body: { reason: "Changed her mind" } });
    expect(cancelled.body.data).toMatchObject({ status: "cancelled", cancelReason: "Changed her mind" });
    expect(await Notification.count({ where: { userId: bella.id, type: "booking.cancelled" } })).toBe(1);
    expect((await call("POST", `/v1/bookings/${id}/cancel`, { token: admin, uni: demo, body: { reason: "again" } })).body.error.code).toBe(
      "BOOKING_CLOSED",
    );

    // The bed is free again
    const all = await call("GET", `/v1/applications/${applications.fay}/rooms?all=true`, { token: admin, uni: demo });
    expect(all.body.data.map((o: any) => o.room.number)).toContain("F-2");
  });
});

describe("closing a window", () => {
  test("moves submitted applications to review and stops new ones", async () => {
    await applyAndApprove("carl", carl, [{ propertyId: hall, roomTypeId: single }], false);

    const dates = await call("PATCH", `/v1/application-windows/${windowId}`, { token: admin, uni: demo, body: { tenancyEnd: "2027-08-31" } });
    expect(dates.body.error.code).toBe("WINDOW_HAS_OFFERS");
    const renamed = await call("PATCH", `/v1/application-windows/${windowId}`, { token: admin, uni: demo, body: { depositSen: 40_000 } });
    expect(renamed.body.data.depositSen).toBe(40_000);

    const closed = await call("POST", `/v1/application-windows/${windowId}/close`, { token: admin, uni: demo });
    expect(closed.body.data).toMatchObject({ status: "closed", acceptingApplications: false });
    const carls = await call("GET", "/v1/applications/mine", { token: carl.token, uni: demo });
    expect(carls.body.data[0].status).toBe("under_review");
    // Eve's draft stays a draft, and can't be submitted any more
    const eves = await call("GET", "/v1/applications/mine", { token: eve.token, uni: demo });
    expect(eves.body.data[0].status).toBe("draft");
    expect((await call("POST", `/v1/applications/${eves.body.data[0].id}/submit`, { token: eve.token, uni: demo })).body.error.code).toBe(
      "WINDOW_CLOSED",
    );

    // Reviewing carries on after closing
    const approved = await call("POST", `/v1/applications/${applications.carl}/approve`, { token: admin, uni: demo, body: {} });
    expect(approved.body.data.status).toBe("approved");
    expect((await call("POST", "/v1/offers", { token: admin, uni: demo, body: offerBody("carl", "M-1") })).status).toBe(201);

    // Withdrawing declines the pending offer
    const withdrawn = await call("POST", `/v1/applications/${applications.carl}/withdraw`, { token: carl.token, uni: demo });
    expect(withdrawn.body.data.status).toBe("withdrawn");
    const carlsOffers = await call("GET", "/v1/offers/mine", { token: carl.token, uni: demo });
    expect(carlsOffers.body.data[0].status).toBe("declined");
  });
});
