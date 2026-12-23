import { beforeAll, describe, expect, test } from "bun:test";
import { Application, ApplicationWindow, AuditLog, Block, Booking, Notification, Offer, Property, Room, RoomType, University, type BookingStatus } from "../src/models";
import { call, createStaff, createStudent } from "./helpers";

// Runs in a university of its own, so other test files aren't affected.

type Person = { id: string; token: string };

let uni: string;
let admin: Person;
let manager: Person; // runs the hall
let outsider: Person; // runs nothing
let hall: string;
let lonelyHall: string; // nobody runs it
let roomTypeId: string;
let windowId: string;
const blocks: Record<string, string> = {};

const DAY = 24 * 60 * 60 * 1000;

/** A new student with a room of their own, checked in unless told otherwise. */
async function resident(name: string, status: BookingStatus = "checked_in", property = hall): Promise<Person> {
  const student = await createStudent(uni, name, { gender: "female" });
  const room = await Room.create({ universityId: uni, blockId: blocks[property]!, roomTypeId, number: `R-${name}` });
  const application = await Application.create({ universityId: uni, windowId, studentId: student.id, status: "approved", preferences: [] });
  const offer = await Offer.create({ universityId: uni, applicationId: application.id, roomId: room.id, expiresAt: new Date(Date.now() + DAY), status: "accepted" });
  await Booking.create({ universityId: uni, offerId: offer.id, studentId: student.id, roomId: room.id, startDate: "2026-12-01", endDate: "2027-05-31", status, rentSen: 0, rentPeriod: "month" });
  return student;
}

const as = (who: Person) => (method: string, path: string, body?: unknown) => call(method, `/v1/repairs${path}`, { token: who.token, uni, body });
const FAN = { title: "Ceiling fan not working", category: "electrical" };
const report = async (who: Person, body: Record<string, unknown> = FAN) => {
  const res = await as(who)("POST", "", body);
  expect(res.status).toBe(201);
  return res.body.data;
};
const told = (who: Person, type: string) => Notification.findAll({ where: { userId: who.id, type }, order: [["createdAt", "ASC"]] });

beforeAll(async () => {
  uni = (await University.create({ slug: `repairs-${crypto.randomUUID().slice(0, 8)}`, name: "Repairs Test University" })).id;
  for (const name of ["Fix Hall", "Lonely Hall"]) {
    const { id } = await Property.create({ universityId: uni, name, address: "1 Spanner Road", ownershipType: "owned" });
    blocks[id] = (await Block.create({ universityId: uni, propertyId: id, name: "Block F", genderRestriction: "mixed" })).id;
    if (name === "Fix Hall") hall = id;
    else lonelyHall = id;
  }
  roomTypeId = (await RoomType.create({ universityId: uni, name: "Single", capacity: 1, basePriceSen: 42_000, billingPeriod: "month" })).id;
  windowId = (await ApplicationWindow.create({ universityId: uni, name: "Now", opensAt: new Date(Date.now() - DAY), closesAt: new Date(Date.now() + DAY), tenancyStart: "2026-12-01", tenancyEnd: "2027-05-31", status: "open" })).id;
  admin = await createStaff(uni, "Ana Admin", "uni_admin");
  manager = await createStaff(uni, "Mo Manager", "property_manager", [hall]);
  outsider = await createStaff(uni, "Oz Outsider", "property_manager");
});

describe("reporting", () => {
  test("a student reports a problem in their room, and the property's managers are told", async () => {
    const student = await resident("Aina");
    const repair = await report(student, { ...FAN, title: "  Ceiling fan not working ", description: " Hums, then stops. ", priority: "urgent" });
    expect(repair).toMatchObject({
      title: "Ceiling fan not working",
      description: "Hums, then stops.",
      category: "electrical",
      priority: "urgent",
      status: "reported",
      closedAt: null,
      updates: [],
      room: { number: "R-Aina", block: { name: "Block F" }, property: { id: hall, name: "Fix Hall" } },
    });
    expect((await as(student)("GET", "/mine")).body.data.map((r: any) => r.id)).toEqual([repair.id]);

    const [note] = await told(manager, "repair.reported");
    expect(note).toMatchObject({ title: "Urgent repair reported in room R-Aina", link: `/staff/repairs?id=${repair.id}` });
    expect(await told(admin, "repair.reported")).toHaveLength(0);
    expect(await told(outsider, "repair.reported")).toHaveLength(0);
    expect(await AuditLog.count({ where: { action: "repair.reported", entityId: repair.id, actorId: student.id } })).toBe(1);
  });

  test("admins are told when nobody runs the property", async () => {
    const repair = await report(await resident("Lena", "checked_in", lonelyHall));
    expect((await told(admin, "repair.reported")).map((n) => n.link)).toEqual([`/staff/repairs?id=${repair.id}`]);
  });

  test("only for a room the student lives in now", async () => {
    for (const status of ["pending_payment", "confirmed", "checked_out", "cancelled"] as const) {
      const res = await as(await resident(`No-${status}`, status))("POST", "", FAN);
      expect([res.status, res.body.error.code]).toEqual([409, "NOT_CHECKED_IN"]);
    }
    expect((await as(manager)("POST", "", FAN)).status).toBe(403);
  });

  test("needs a title and a known category", async () => {
    const student = await resident("Vic");
    for (const body of [{ category: "electrical" }, { ...FAN, title: "   " }, { ...FAN, category: "ghosts" }, { ...FAN, priority: "yesterday" }]) {
      expect((await as(student)("POST", "", body)).status).toBe(400);
    }
    expect((await as(student)("GET", "/mine")).body.data).toEqual([]);
  });
});

describe("staff updates", () => {
  test("notes and status changes build a history the student is told about", async () => {
    const student = await resident("Hana");
    const { id } = await report(student);
    const first = await as(manager)("POST", `/${id}/updates`, { status: "in_progress", note: "Assigned to the maintenance team." });
    expect(first.status).toBe(201);
    await as(admin)("POST", `/${id}/updates`, { note: " Part ordered. ", postedAs: "Technician" });

    const mine = (await as(student)("GET", `/${id}`)).body.data;
    expect(mine).toMatchObject({ status: "in_progress", closedAt: null });
    expect(mine.updates.map((u: any) => [u.postedAs, u.note, u.status, u.author])).toEqual([
      ["Technician", "Part ordered.", null, null],
      ["Housing office", "Assigned to the maintenance team.", "in_progress", null],
    ]);
    // Staff also see who wrote it
    expect((await as(manager)("GET", `/${id}`)).body.data.updates[0].author).toEqual({ id: admin.id, name: "Ana Admin" });
    expect((await told(student, "repair.updated")).map((n) => n.title)).toEqual([
      "Repair in progress: Ceiling fan not working",
      "Update on your repair: Ceiling fan not working",
    ]);
  });

  test("resolving closes it, and it can be reopened", async () => {
    const student = await resident("Rosa");
    const { id } = await report(student);
    const done = (await as(manager)("POST", `/${id}/updates`, { status: "resolved" })).body.data;
    expect(done.status).toBe("resolved");
    expect(done.closedAt).not.toBeNull();
    const again = await as(student)("POST", `/${id}/cancel`);
    expect([again.status, again.body.error.code]).toEqual([409, "REPAIR_CLOSED"]);
    const reopened = (await as(manager)("POST", `/${id}/updates`, { status: "in_progress", note: "Broke again." })).body.data;
    expect(reopened).toMatchObject({ status: "in_progress", closedAt: null });
    expect(reopened.updates).toHaveLength(2);
  });

  test("a new priority alone is recorded without bothering the student", async () => {
    const student = await resident("Pia");
    const { id } = await report(student);
    const res = await as(manager)("POST", `/${id}/updates`, { priority: "urgent" });
    expect(res.body.data).toMatchObject({ priority: "urgent", updates: [] });
    expect(await told(student, "repair.updated")).toHaveLength(0);
    expect((await AuditLog.findOne({ where: { action: "repair.updated", entityId: id } }))!.changes).toEqual({ priority: ["normal", "urgent"] });
  });

  test("an update that changes nothing is refused", async () => {
    const { id } = await report(await resident("Nil"));
    for (const body of [{}, { note: "  " }, { priority: "normal" }]) {
      expect((await as(manager)("POST", `/${id}/updates`, body)).body.error.fields).toHaveProperty("note");
    }
    expect((await as(manager)("POST", `/${id}/updates`, { status: "cancelled" })).status).toBe(400);
  });
});

test("a student can cancel, after which staff can't update it", async () => {
  const student = await resident("Cam");
  const other = await resident("Eve");
  const { id } = await report(student);
  expect((await as(other)("POST", `/${id}/cancel`)).status).toBe(404);
  const res = await as(student)("POST", `/${id}/cancel`);
  expect(res.body.data).toMatchObject({ status: "cancelled", updates: [{ postedAs: "Student", status: "cancelled" }] });
  const late = await as(manager)("POST", `/${id}/updates`, { note: "On our way" });
  expect([late.status, late.body.error.code]).toEqual([409, "REPAIR_CANCELLED"]);
});

describe("who sees what", () => {
  test("students see their own, managers their properties', admins all", async () => {
    const student = await resident("Mia");
    const { id } = await report(student, { ...FAN, title: "Leaking tap", category: "plumbing" });
    expect((await as(await resident("Zed"))("GET", `/${id}`)).status).toBe(404);
    expect((await as(outsider)("GET", `/${id}`)).status).toBe(404);
    expect((await as(outsider)("POST", `/${id}/updates`, { note: "Hi" })).status).toBe(403);
    expect((await as(student)("POST", `/${id}/updates`, { note: "Hi" })).status).toBe(403);
    expect((await as(student)("GET", "")).status).toBe(403);
    expect((await as(outsider)("GET", "")).body.page.total).toBe(0);
    expect((await as(outsider)("GET", `?propertyId=${hall}`)).body.error.code).toBe("PROPERTY_NOT_ALLOWED");
    expect((await as(admin)("GET", "")).body.page.total).toBe((await as(manager)("GET", "")).body.page.total + 1);

    const elsewhere = (await University.create({ slug: `else-${crypto.randomUUID().slice(0, 8)}`, name: "Elsewhere" })).id;
    const theirs = await createStaff(elsewhere, "Tia", "uni_admin");
    expect((await call("GET", `/v1/repairs/${id}`, { token: theirs.token, uni: elsewhere })).status).toBe(404);
  });

  test("filters, search, pages, and urgent ones first among those still open", async () => {
    const student = await resident("Quinn");
    const slow = await report(student, { ...FAN, title: "Quinn slow", category: "other" });
    const fast = await report(student, { ...FAN, title: "Quinn fast", category: "pests", priority: "urgent" });
    const done = await report(student, { ...FAN, title: "Quinn done" });
    await as(manager)("POST", `/${slow.id}/updates`, { note: "One" });
    await as(manager)("POST", `/${slow.id}/updates`, { note: "Two" });
    await as(manager)("POST", `/${done.id}/updates`, { status: "resolved" });
    const ids = async (query: string) => (await as(manager)("GET", query)).body.data.map((r: any) => r.id);
    expect(await ids("?q=quinn&open=true")).toEqual([fast.id, slow.id]);
    expect(await ids("?q=r-quinn")).toEqual([done.id, fast.id, slow.id]);
    expect(await ids("?q=quinn&status=resolved")).toEqual([done.id]);
    expect(await ids("?q=quinn&category=pests")).toEqual([fast.id]);
    expect(await ids("?q=quinn&priority=normal&sort=createdAt")).toEqual([slow.id, done.id]);
    const paged = (await as(manager)("GET", "?q=quinn&pageSize=1&page=3")).body;
    expect([paged.page.total, paged.data.map((r: any) => [r.id, r.updates.length])]).toEqual([3, [[slow.id, 2]]]);
  });
});
