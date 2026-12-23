import { beforeAll, describe, expect, spyOn, test } from "bun:test";
import { app } from "../src/app";
import { Property, User } from "../src/models";
import { call, login, uniId } from "./helpers";

let demo: string;
let second: string;
let admin: string;
let manager: string;
let student: string;
let cempaka: string; // the demo manager runs this one
let residensi: string; // leased
let kolejLama: string; // inactive

const propertyId = async (name: string) => (await Property.findOne({ where: { name } }))!.id;

// 1×1 transparent PNG
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));

/** Requests an upload URL and, unless `put` is false, uploads the bytes to it. */
async function upload(token: string, purpose: string, opts: { put?: boolean; contentType?: string; bytes?: Uint8Array } = {}) {
  const contentType = opts.contentType ?? "image/png";
  const bytes = opts.bytes ?? PNG;
  const ticket = await call("POST", "/v1/uploads", {
    token,
    uni: demo,
    body: { purpose, fileName: "Photo 1.PNG", contentType, sizeBytes: bytes.length },
  });
  expect(ticket.status).toBe(201);
  if (opts.put !== false) {
    const res = await putFile(ticket.body.data.uploadUrl, contentType, bytes);
    expect(res.status).toBe(200);
  }
  return ticket.body.data as { key: string; uploadUrl: string };
}

const putFile = (url: string, contentType: string, bytes: Uint8Array) =>
  app.handle(new Request(url, { method: "PUT", headers: { "content-type": contentType }, body: bytes }));

const getFile = (url: string) => app.handle(new Request(url));

beforeAll(async () => {
  demo = await uniId("demo");
  second = await uniId("kolej-contoh");
  admin = await login("admin@demo.test");
  manager = await login("manager@demo.test");
  student = await login("student@demo.test");
  cempaka = await propertyId("Kolej Kediaman Cempaka");
  residensi = await propertyId("Residensi Taman Ilmu");
  kolejLama = await propertyId("Kolej Lama");
});

describe("properties", () => {
  test("students see active properties only", async () => {
    const list = await call("GET", "/v1/properties", { token: student, uni: demo });
    expect(list.status).toBe(200);
    const names = list.body.data.map((p: any) => p.name);
    expect(names).toContain("Kolej Kediaman Cempaka");
    expect(names).not.toContain("Kolej Lama");
    // A status filter doesn't let students see inactive ones
    const filtered = await call("GET", "/v1/properties?status=inactive", { token: student, uni: demo });
    expect(filtered.body.data.every((p: any) => p.status === "active")).toBe(true);
    expect((await call("GET", `/v1/properties/${kolejLama}`, { token: student, uni: demo })).status).toBe(404);

    const staff = await call("GET", "/v1/properties?status=inactive", { token: admin, uni: demo });
    expect(staff.body.data.map((p: any) => p.name)).toEqual(["Kolej Lama"]);
  });

  test("detail lists blocks and the room types on offer with their price range", async () => {
    const res = await call("GET", `/v1/properties/${residensi}`, { token: student, uni: demo });
    expect(res.status).toBe(200);
    const p = res.body.data;
    expect(p).toMatchObject({ ownershipType: "leased", lat: 3.172, coverPhotoUrl: null });
    expect(p.blocks).toEqual([expect.objectContaining({ name: "Tower 1", genderRestriction: "mixed", roomCount: 6 })]);
    const single = p.roomTypes.find((rt: any) => rt.name === "Single en-suite");
    expect(single).toMatchObject({ rooms: 2, availableRooms: 2, priceFromSen: 65_000, priceToSen: 72_000, billingPeriod: "month" });
  });

  test("another university's property is not found", async () => {
    expect((await call("GET", `/v1/properties/${cempaka}`, { token: manager, uni: second })).status).toBe(404);
  });

  test("admins create and edit; names are unique ignoring case", async () => {
    const created = await call("POST", "/v1/properties", {
      token: admin,
      uni: demo,
      body: { name: "Kolej Baru", address: "Jalan Baru 1", ownershipType: "owned", amenities: ["Wi-Fi", " Wi-Fi ", "Gym"] },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: "active", amenities: ["Wi-Fi", "Gym"], blocks: [], roomTypes: [] });
    const id = created.body.data.id;

    const dup = await call("POST", "/v1/properties", {
      token: admin,
      uni: demo,
      body: { name: "kolej baru", address: "x", ownershipType: "owned" },
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.fields.name).toBeString();

    const bad = await call("POST", "/v1/properties", {
      token: admin,
      uni: demo,
      body: { name: "Somewhere", address: "x", ownershipType: "rented", lat: 120 },
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(["ownershipType", "lat"]));

    const edited = await call("PATCH", `/v1/properties/${id}`, { token: admin, uni: demo, body: { campus: "North", status: "inactive" } });
    expect(edited.body.data).toMatchObject({ campus: "North", status: "inactive", name: "Kolej Baru" });
    expect((await call("GET", `/v1/properties/${id}`, { token: student, uni: demo })).status).toBe(404);
  });

  describe("nearby places", () => {
    const at = (lat: number, lng: number) => ({ center: { lat, lon: lng } });
    const LAT = 3.172;
    const LNG = 101.72;
    const elements = [
      { ...at(LAT + 0.02, LNG), tags: { railway: "station", name: "Far MRT", network: "MRT Putrajaya Line", station: "subway" } },
      { ...at(LAT + 0.005, LNG), tags: { railway: "station", name: "Near LRT", station: "light_rail" } },
      { ...at(LAT + 0.006, LNG), tags: { railway: "station", name: "Near LRT", station: "light_rail" } }, // the same one, mapped twice
      { ...at(LAT + 0.001, LNG), tags: { railway: "station", name: "Closed", disused: "yes" } },
      ...[1, 2, 3].map((n) => ({ lat: LAT + n / 1000, lon: LNG, tags: { highway: "bus_stop", name: `Stop ${n}` } })),
      { ...at(LAT, LNG + 0.01), tags: { amenity: "university", name: "Test University" } },
      { lat: LAT, lon: LNG + 0.002, tags: { shop: "supermarket", name: "Kedai" } },
      { lat: LAT, lon: LNG, tags: { shop: "convenience" } }, // no name
    ];
    const find = (token: string, id: string) => call("POST", `/v1/properties/${id}/nearby`, { token, uni: demo });

    test("an admin looks them up; everyone sees them, nearest first", async () => {
      const map = spyOn(globalThis, "fetch").mockImplementation((async () => Response.json({ elements })) as unknown as typeof fetch);
      try {
        expect((await find(manager, residensi)).status).toBe(403);
        expect(map).not.toHaveBeenCalled();
        const res = await find(admin, residensi);
        expect(res.status).toBe(200);
        expect(map).toHaveBeenCalledTimes(1);
      } finally {
        map.mockRestore();
      }
      const seen = (await call("GET", `/v1/public/properties/${residensi}`)).body.data;
      expect(seen.nearby.map((n: any) => [n.kind, n.name])).toEqual([
        ["bus", "Stop 1"],
        ["bus", "Stop 2"],
        ["grocery", "Kedai"],
        ["lrt", "Near LRT"],
        ["university", "Test University"],
        ["mrt", "Far MRT"],
      ]);
      expect(seen.nearby[0].distanceM).toBeWithin(105, 118); // 0.001° of latitude
      expect(seen.nearbyUpdatedAt).toBeString();
    });

    test("a busy map service leaves the stored places alone", async () => {
      const map = spyOn(globalThis, "fetch").mockImplementation((async () => new Response("full", { status: 502 })) as unknown as typeof fetch);
      try {
        const res = await find(admin, residensi);
        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe("MAP_SERVICE_BUSY");
      } finally {
        map.mockRestore();
      }
      const p = (await call("GET", `/v1/properties/${residensi}`, { token: admin, uni: demo })).body.data;
      expect(p.nearby).toHaveLength(6);
    });

    test("moving the property clears them; other edits don't", async () => {
      const patch = (body: object) => call("PATCH", `/v1/properties/${residensi}`, { token: admin, uni: demo, body });
      expect((await patch({ campus: "Kuala Lumpur", lat: LAT, lng: LNG })).body.data.nearby).toHaveLength(6);
      expect((await patch({ lat: 3.18 })).body.data).toMatchObject({ nearby: [], nearbyUpdatedAt: null });
      await patch({ campus: "City campus", lat: LAT });
    });

    test("needs coordinates", async () => {
      const res = await find(admin, kolejLama);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("NO_COORDINATES");
    });
  });

  test("naming a property manager as manager gives them access", async () => {
    const managerUser = await User.findOne({ where: { email: "manager@demo.test" } });
    const created = await call("POST", "/v1/properties", {
      token: admin,
      uni: demo,
      body: { name: "Kolej Mawar", address: "Jalan Mawar", ownershipType: "owned", managerId: managerUser!.id },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.manager).toEqual({ id: managerUser!.id, name: "Mei Ling Manager" });
    const me = await call("GET", "/v1/me", { token: manager });
    const membership = me.body.data.memberships.find((m: any) => m.slug === "demo");
    expect(membership.propertyIds).toEqual(expect.arrayContaining([cempaka, created.body.data.id]));

    const studentUser = await User.findOne({ where: { email: "student@demo.test" } });
    const notStaff = await call("PATCH", `/v1/properties/${created.body.data.id}`, {
      token: admin,
      uni: demo,
      body: { managerId: studentUser!.id },
    });
    expect(notStaff.status).toBe(400);
    expect(notStaff.body.error.fields.managerId).toBeString();
  });

  test("only admins create properties", async () => {
    const body = { name: "Nope", address: "x", ownershipType: "owned" };
    expect((await call("POST", "/v1/properties", { token: manager, uni: demo, body })).status).toBe(403);
    expect((await call("POST", "/v1/properties", { token: student, uni: demo, body })).status).toBe(403);
  });
});

describe("blocks and room types", () => {
  test("blocks: add, rename, unique per property", async () => {
    const created = await call("POST", `/v1/properties/${residensi}/blocks`, { token: admin, uni: demo, body: { name: "Tower 2" } });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: "Tower 2", genderRestriction: "mixed", roomCount: 0 });

    const dup = await call("POST", `/v1/properties/${residensi}/blocks`, { token: admin, uni: demo, body: { name: "tower 2" } });
    expect(dup.status).toBe(400);
    // The same name in another property is fine
    const other = await call("POST", `/v1/properties/${cempaka}/blocks`, { token: admin, uni: demo, body: { name: "Tower 2" } });
    expect(other.status).toBe(201);

    const edited = await call("PATCH", `/v1/blocks/${created.body.data.id}`, {
      token: admin,
      uni: demo,
      body: { genderRestriction: "female" },
    });
    expect(edited.body.data.genderRestriction).toBe("female");

    const list = await call("GET", `/v1/properties/${residensi}/blocks`, { token: student, uni: demo });
    expect(list.body.data.map((b: any) => b.name)).toEqual(["Tower 1", "Tower 2"]);
    expect((await call("PATCH", `/v1/blocks/${created.body.data.id}`, { token: manager, uni: demo, body: { name: "X" } })).status).toBe(403);
  });

  test("room types: create, list with room counts, price changes are audited", async () => {
    const bad = await call("POST", "/v1/room-types", {
      token: admin,
      uni: demo,
      body: { name: "Broken", capacity: 0, basePriceSen: 10.5, billingPeriod: "week" },
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(["capacity", "basePriceSen", "billingPeriod"]));

    const created = await call("POST", "/v1/room-types", {
      token: admin,
      uni: demo,
      body: { name: "Studio", capacity: 1, basePriceSen: 80_000, billingPeriod: "month" },
    });
    expect(created.status).toBe(201);
    const id = created.body.data.id;

    const edited = await call("PATCH", `/v1/room-types/${id}`, { token: admin, uni: demo, body: { basePriceSen: 85_000 } });
    expect(edited.body.data.basePriceSen).toBe(85_000);

    const list = await call("GET", "/v1/room-types?sort=-basePriceSen", { token: student, uni: demo });
    expect(list.body.data[0]).toMatchObject({ name: "Twin shared", roomCount: 12 });

    const log = await call("GET", "/v1/audit-log?pageSize=100", { token: admin, uni: demo });
    expect(log.body.data.find((l: any) => l.action === "room_type.price_change" && l.entityId === id)?.changes).toEqual({
      basePriceSen: [80_000, 85_000],
    });
  });
});

describe("rooms", () => {
  let blockA: string;
  let towerRoom: string;
  let singleType: string;

  beforeAll(async () => {
    const blocks = await call("GET", `/v1/properties/${cempaka}/blocks`, { token: admin, uni: demo });
    blockA = blocks.body.data.find((b: any) => b.name === "Block A").id;
    const rooms = await call("GET", `/v1/rooms?propertyId=${residensi}&q=T1-301`, { token: admin, uni: demo });
    towerRoom = rooms.body.data[0].id;
    singleType = rooms.body.data[0].roomType.id;
  });

  test("admins create rooms; numbers are unique per block", async () => {
    const created = await call("POST", "/v1/rooms", {
      token: admin,
      uni: demo,
      body: { blockId: blockA, roomTypeId: singleType, number: "A-301", floor: 3 },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      number: "A-301",
      status: "available",
      priceOverrideSen: null,
      priceSen: 65_000,
      property: { id: cempaka },
      block: { name: "Block A", genderRestriction: "female" },
    });

    const dup = await call("POST", "/v1/rooms", { token: admin, uni: demo, body: { blockId: blockA, roomTypeId: singleType, number: "a-301" } });
    expect(dup.status).toBe(400);
    expect(dup.body.error.fields.number).toBeString();

    const foreign = await call("POST", "/v1/rooms", {
      token: admin,
      uni: demo,
      body: { blockId: crypto.randomUUID(), roomTypeId: crypto.randomUUID(), number: "Z-1" },
    });
    expect(foreign.status).toBe(400);
    expect(Object.keys(foreign.body.error.fields).sort()).toEqual(["blockId", "roomTypeId"]);
  });

  test("the room list filters and pages", async () => {
    const res = await call("GET", `/v1/rooms?blockId=${blockA}&floor=1&pageSize=2`, { token: admin, uni: demo });
    expect(res.status).toBe(200);
    expect(res.body.page).toEqual({ page: 1, pageSize: 2, total: 4 });
    expect(res.body.data.map((r: any) => r.number)).toEqual(["A-101", "A-102"]);

    const maintenance = await call("GET", "/v1/rooms?status=maintenance", { token: admin, uni: demo });
    expect(maintenance.body.data.map((r: any) => r.number)).toEqual(["A-101"]);
    expect((await call("GET", "/v1/rooms", { token: student, uni: demo })).status).toBe(403);
  });

  test("property managers see and change only their properties' rooms, and only the status", async () => {
    const list = await call("GET", "/v1/rooms?pageSize=100", { token: manager, uni: demo });
    expect(list.status).toBe(200);
    // Kolej Cempaka, and Kolej Mawar from an earlier test (no rooms)
    expect(new Set(list.body.data.map((r: any) => r.property.name))).toEqual(new Set(["Kolej Kediaman Cempaka"]));

    const other = await call("GET", `/v1/rooms?propertyId=${residensi}`, { token: manager, uni: demo });
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe("PROPERTY_NOT_ALLOWED");
    expect((await call("GET", `/v1/rooms/${towerRoom}`, { token: manager, uni: demo })).status).toBe(403);
    expect((await call("PATCH", `/v1/rooms/${towerRoom}`, { token: manager, uni: demo, body: { status: "blocked" } })).status).toBe(403);

    const own = list.body.data.find((r: any) => r.number === "A-102");
    const status = await call("PATCH", `/v1/rooms/${own.id}`, { token: manager, uni: demo, body: { status: "maintenance" } });
    expect(status.status).toBe(200);
    expect(status.body.data.status).toBe("maintenance");

    const price = await call("PATCH", `/v1/rooms/${own.id}`, { token: manager, uni: demo, body: { priceOverrideSen: 1 } });
    expect(price.status).toBe(403);
    expect(price.body.error.code).toBe("STATUS_ONLY");
  });

  test("admins change price and status; each is audited separately", async () => {
    const res = await call("PATCH", `/v1/rooms/${towerRoom}`, {
      token: admin,
      uni: demo,
      body: { priceOverrideSen: null, status: "blocked", floor: 4 },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ priceOverrideSen: null, priceSen: 65_000, status: "blocked", floor: 4 });

    const log = await call("GET", "/v1/audit-log?pageSize=100", { token: admin, uni: demo });
    const entries = log.body.data.filter((l: any) => l.entityId === towerRoom);
    expect(entries.map((l: any) => l.action).sort()).toEqual(["room.price_change", "room.status_change", "room.updated"]);
    expect(entries.find((l: any) => l.action === "room.price_change").changes).toEqual({ priceOverrideSen: [72_000, null] });

    // Blocked rooms drop out of what students are offered
    const detail = await call("GET", `/v1/properties/${residensi}`, { token: student, uni: demo });
    expect(detail.body.data.roomTypes.find((rt: any) => rt.name === "Single en-suite")).toMatchObject({ rooms: 1, priceToSen: 65_000 });
  });
});

describe("head leases", () => {
  const lease = { landlordName: "Tan Holdings", startDate: "2029-01-01", endDate: "2030-12-31", monthlyRentSen: 3_000_000 };

  test("only leased properties have them", async () => {
    const res = await call("POST", `/v1/properties/${cempaka}/head-leases`, { token: admin, uni: demo, body: lease });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROPERTY_NOT_LEASED");
  });

  test("dates must be real and in order, and leases can't overlap", async () => {
    const fake = await call("POST", `/v1/properties/${residensi}/head-leases`, {
      token: admin,
      uni: demo,
      body: { ...lease, startDate: "2029-02-30" },
    });
    expect(fake.status).toBe(400);
    expect(fake.body.error.fields.startDate).toBeString();

    const backwards = await call("POST", `/v1/properties/${residensi}/head-leases`, {
      token: admin,
      uni: demo,
      body: { ...lease, endDate: "2028-06-01" },
    });
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.fields.endDate).toBeString();

    // The seeded lease runs to 2028-12-31
    const overlap = await call("POST", `/v1/properties/${residensi}/head-leases`, {
      token: admin,
      uni: demo,
      body: { ...lease, startDate: "2028-12-01" },
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe("LEASE_OVERLAP");

    const created = await call("POST", `/v1/properties/${residensi}/head-leases`, { token: admin, uni: demo, body: lease });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ startDate: "2029-01-01", endDate: "2030-12-31", documentUrl: null });

    const moved = await call("PATCH", `/v1/head-leases/${created.body.data.id}`, { token: admin, uni: demo, body: { startDate: "2028-11-01" } });
    expect(moved.status).toBe(409);

    const list = await call("GET", `/v1/properties/${residensi}/head-leases`, { token: admin, uni: demo });
    expect(list.body.data.map((l: any) => l.startDate)).toEqual(["2029-01-01", "2026-01-01"]);
    expect((await call("GET", `/v1/properties/${residensi}/head-leases`, { token: manager, uni: demo })).status).toBe(403);
  });

  test("a scanned agreement comes back as a link", async () => {
    const { key } = await upload(admin, "lease_document", { contentType: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.4") });
    const list = await call("GET", `/v1/properties/${residensi}/head-leases`, { token: admin, uni: demo });
    const id = list.body.data[0].id;
    const res = await call("PATCH", `/v1/head-leases/${id}`, { token: admin, uni: demo, body: { documentKey: key } });
    expect(res.status).toBe(200);
    const file = await getFile(res.body.data.documentUrl);
    expect(file.status).toBe(200);
    expect(await file.text()).toBe("%PDF-1.4");

    // A media upload can't stand in for a lease document
    const media = await upload(admin, "media");
    const wrong = await call("PATCH", `/v1/head-leases/${id}`, { token: admin, uni: demo, body: { documentKey: media.key } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields.documentKey).toBeString();
  });
});

describe("uploads and media", () => {
  test("each purpose has its roles, file types and size limit", async () => {
    const asStudent = await call("POST", "/v1/uploads", {
      token: student,
      uni: demo,
      body: { purpose: "media", fileName: "a.png", contentType: "image/png", sizeBytes: 10 },
    });
    expect(asStudent.status).toBe(403);

    const exe = await call("POST", "/v1/uploads", {
      token: student,
      uni: demo,
      body: { purpose: "id_document", fileName: "a.exe", contentType: "application/x-msdownload", sizeBytes: 10 },
    });
    expect(exe.status).toBe(400);
    expect(exe.body.error.fields.contentType).toBeString();

    const huge = await call("POST", "/v1/uploads", {
      token: student,
      uni: demo,
      body: { purpose: "id_document", fileName: "a.pdf", contentType: "application/pdf", sizeBytes: 11 * 1024 * 1024 },
    });
    expect(huge.status).toBe(400);
    expect(huge.body.error.fields.sizeBytes).toContain("10 MB");
  });

  test("upload links check their signature, type and size", async () => {
    const ticket = await upload(admin, "media", { put: false });
    expect(ticket.key).toMatch(new RegExp(`^${demo}/media/[0-9a-f-]{36}/photo-1.png$`));

    expect((await putFile(ticket.uploadUrl, "image/jpeg", PNG)).status).toBe(403);
    expect((await putFile(ticket.uploadUrl.replace("sig=", "sig=x"), "image/png", PNG)).status).toBe(403);
    expect((await putFile(ticket.uploadUrl, "image/png", new Uint8Array(PNG.length + 1))).status).toBe(413);
    expect((await putFile(ticket.uploadUrl, "image/png", PNG)).status).toBe(200);
  });

  test("attach a photo to a property; it becomes the cover; deleting removes the file", async () => {
    const pending = await upload(admin, "media", { put: false });
    const early = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "property", ownerId: cempaka, kind: "photo", key: pending.key },
    });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("UPLOAD_NOT_FINISHED");

    const { key } = await upload(admin, "media");
    const asVideo = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "property", ownerId: cempaka, kind: "video", key },
    });
    expect(asVideo.status).toBe(400);
    expect(asVideo.body.error.fields.kind).toBeString();

    const wrongOwner = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "room", ownerId: cempaka, kind: "photo", key },
    });
    expect(wrongOwner.status).toBe(400);
    expect(wrongOwner.body.error.fields.ownerId).toBeString();

    const created = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "property", ownerId: cempaka, kind: "photo", key, caption: "Front gate" },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ caption: "Front gate", sortOrder: 0 });
    const file = await getFile(created.body.data.url);
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);

    const detail = await call("GET", `/v1/properties/${cempaka}`, { token: student, uni: demo });
    expect(detail.body.data.coverPhotoUrl).toBeString();
    expect(detail.body.data.media).toHaveLength(1);

    const second = await upload(admin, "media");
    const next = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "property", ownerId: cempaka, kind: "panorama", key: second.key },
    });
    expect(next.body.data.sortOrder).toBe(1);

    const id = created.body.data.id;
    expect((await call("PATCH", `/v1/media/${id}`, { token: admin, uni: demo, body: { sortOrder: 5 } })).body.data.sortOrder).toBe(5);
    expect((await call("DELETE", `/v1/media/${id}`, { token: admin, uni: demo })).status).toBe(200);
    expect((await getFile(created.body.data.url)).status).toBe(404);
    expect((await call("DELETE", `/v1/media/${id}`, { token: admin, uni: demo })).status).toBe(404);
  });

  test("file links stop working when tampered with", async () => {
    const { key } = await upload(admin, "media");
    const media = await call("POST", "/v1/media", {
      token: admin,
      uni: demo,
      body: { ownerType: "property", ownerId: residensi, kind: "photo", key },
    });
    const url: string = media.body.data.url;
    expect((await getFile(url.replace(/expires=\d+/, "expires=9999999999"))).status).toBe(403);
    expect((await getFile(url.replace("/media/", "/id_document/"))).status).toBe(403);
  });

  test("a student's ID document must be their own upload", async () => {
    const profile = (await call("GET", "/v1/me/student-profile", { token: student, uni: demo })).body.data;
    const body = {
      matricNumber: profile.matricNumber,
      programme: profile.programme,
      gender: profile.gender,
      emergencyContact: profile.emergencyContact,
    };

    const made = await call("PUT", "/v1/me/student-profile", { token: student, uni: demo, body: { ...body, idDocumentKey: "made-up" } });
    expect(made.status).toBe(400);
    expect(made.body.error.fields.idDocumentKey).toBeString();

    const { key } = await upload(student, "id_document");
    const saved = await call("PUT", "/v1/me/student-profile", { token: student, uni: demo, body: { ...body, idDocumentKey: key } });
    expect(saved.status).toBe(200);
    expect(saved.body.data.idDocumentKey).toBe(key);
    expect((await getFile(saved.body.data.idDocumentUrl)).status).toBe(200);

    // The housing office sees the link too
    const me = await call("GET", "/v1/me", { token: student });
    const listed = await call("GET", `/v1/students/${me.body.data.user.id}`, { token: admin, uni: demo });
    expect(listed.body.data.profile.idDocumentUrl).toBeString();
  });
});

describe("property ids elsewhere are checked", () => {
  test("staff properties and announcements need real properties", async () => {
    const invite = await call("POST", "/v1/members", {
      token: admin,
      uni: demo,
      body: { email: "ghost.manager@demo.test", name: "Ghost", role: "property_manager", propertyIds: [crypto.randomUUID()] },
    });
    expect(invite.status).toBe(400);
    expect(invite.body.error.fields.propertyIds).toBeString();

    const post = await call("POST", "/v1/announcements", {
      token: admin,
      uni: demo,
      body: { title: "Hi", body: "There", propertyId: crypto.randomUUID() },
    });
    expect(post.status).toBe(400);
    expect(post.body.error.fields.propertyId).toBeString();

    const ok = await call("POST", "/v1/announcements", { token: manager, uni: demo, body: { title: "Lift", body: "Fixed", propertyId: cempaka } });
    expect(ok.status).toBe(201);
  });
});
