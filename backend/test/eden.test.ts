// Checks the API through Eden Treaty, the typed client the frontend uses.
// If this file stops type-checking, the frontend's calls will break the same way.
import { treaty } from "@elysiajs/eden";
import { expect, test } from "bun:test";
import { app } from "../src/app";
import { PASSWORD, uniId } from "./helpers";

test("typed client: sign in, read /v1/me and a list", async () => {
  const anon = treaty(app);
  const { data: login, error } = await anon.auth.login.post({ email: "admin@demo.test", password: PASSWORD });
  expect(error).toBeNull();
  const accessToken: string = login!.data.accessToken;

  const client = treaty(app, {
    headers: { authorization: `Bearer ${accessToken}`, "x-university-id": await uniId("demo") },
  });
  const me = await client.v1.me.get();
  const role: "student" | "property_manager" | "uni_admin" | "platform_admin" = me.data!.data.memberships[0]!.role;
  expect(role).toBe("uni_admin");

  const students = await client.v1.students.get({ query: { page: 1, pageSize: 2, sort: "name" } });
  expect(students.data!.page.pageSize).toBe(2);

  const forbidden = await client.v1["audit-log"].get({ headers: { "x-university-id": crypto.randomUUID() } });
  expect(forbidden.error?.status).toBe(403);
  if (forbidden.error?.status === 403) {
    const code: string = forbidden.error.value.error.code;
    expect(code).toBe("NOT_A_MEMBER");
  }
});

test("typed client: properties, rooms and uploads", async () => {
  const anon = treaty(app);
  const { data: login } = await anon.auth.login.post({ email: "admin@demo.test", password: PASSWORD });
  const client = treaty(app, {
    headers: { authorization: `Bearer ${login!.data.accessToken}`, "x-university-id": await uniId("demo") },
  });

  const properties = await client.v1.properties.get({ query: { sort: "name" } });
  const first = properties.data!.data[0]!;
  const ownership: "owned" | "leased" = first.ownershipType;
  expect(["owned", "leased"]).toContain(ownership);

  const detail = await client.v1.properties({ id: first.id }).get();
  const priceFrom: number | undefined = detail.data!.data.roomTypes[0]?.priceFromSen;
  expect(priceFrom === undefined || typeof priceFrom === "number").toBe(true);

  const rooms = await client.v1.rooms.get({ query: { status: "available", pageSize: 1 } });
  const priceSen: number = rooms.data!.data[0]!.priceSen;
  expect(priceSen).toBeGreaterThan(0);

  const ticket = await client.v1.uploads.post({ purpose: "media", fileName: "a.png", contentType: "image/png", sizeBytes: 1 });
  const method: "PUT" = ticket.data!.data.method;
  expect(method).toBe("PUT");
});

test("typed client: application windows, applications and bookings", async () => {
  const anon = treaty(app);
  const uni = await uniId("demo");
  const signIn = async (email: string) => {
    const { data } = await anon.auth.login.post({ email, password: PASSWORD });
    return treaty(app, { headers: { authorization: `Bearer ${data!.data.accessToken}`, "x-university-id": uni } });
  };
  const admin = await signIn("admin@demo.test");
  const student = await signIn("student@demo.test");

  const windows = await student.v1["application-windows"].get({ query: {} });
  const open = windows.data!.data.find((w) => w.name === "Semester 2 2026/27")!;
  const accepting: boolean = open.acceptingApplications;
  expect(accepting).toBe(true);

  // The demo student's seeded application, in the review queue
  const mine = await student.v1.applications.mine.get();
  const application = mine.data!.data[0]!;
  const status: "draft" | "submitted" | "under_review" | "approved" | "rejected" | "withdrawn" = application.status;
  expect(status).toBe("submitted");
  expect(application.preferences.map((p) => p.roomType.name)).toEqual(["Single en-suite", "Twin shared"]);

  const queue = await admin.v1.applications.get({ query: { windowId: open.id } });
  expect(queue.data!.data.map((a) => a.id)).toContain(application.id);

  const options = await admin.v1.applications({ id: application.id }).rooms.get({ query: {} });
  const freeBeds: number | undefined = options.data!.data[0]?.freeBeds;
  expect(freeBeds).toBeGreaterThan(0);
  // Block A is female-only, and A-101 is under maintenance
  expect(options.data!.data[0]!.room.number).toBe("A-201");

  const approve = await admin.v1.applications({ id: application.id }).approve.post({});
  expect(approve.error?.status).toBe(409);
  if (approve.error?.status === 409) expect(approve.error.value.error.code).toBe("STUDENT_NOT_VERIFIED");

  const bookings = await admin.v1.bookings.get({ query: { status: "checked_in" } });
  expect(bookings.data!.page.total).toBe(0);
  const invoices = await admin.v1.invoices.get({ query: { status: "unpaid" } });
  const balances: number[] = invoices.data!.data.map((i) => i.balanceSen);
  expect(balances).toEqual([]);
});
