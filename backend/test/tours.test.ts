import { beforeAll, describe, expect, test } from "bun:test";
import { app } from "../src/app";
import { MediaLink, Property, RoomType } from "../src/models";
import { call, login, uniId } from "./helpers";

// 360° tours: panoramas, the arrows between them, and what visitors see.

let demo: string;
let admin: string;
let manager: string;
let student: string;
let cempaka: string;
let residensi: string;

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));

async function upload() {
  const ticket = await call("POST", "/v1/uploads", {
    token: admin,
    uni: demo,
    body: { purpose: "media", fileName: "room.png", contentType: "image/png", sizeBytes: PNG.length },
  });
  await app.handle(new Request(ticket.body.data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: PNG }));
  return ticket.body.data.key as string;
}

async function attach(ownerType: string, ownerId: string, caption: string, extra: Record<string, unknown> = {}) {
  return call("POST", "/v1/media", {
    token: admin,
    uni: demo,
    body: { ownerType, ownerId, kind: "panorama", key: await upload(), caption, ...extra },
  });
}

const setLinks = (id: string, links: unknown[], token = admin) => call("PUT", `/v1/media/${id}/links`, { token, uni: demo, body: { links } });
const publicPage = async (id: string) => (await call("GET", `/v1/public/properties/${id}`)).body.data;

beforeAll(async () => {
  demo = await uniId("demo");
  admin = await login("admin@demo.test");
  manager = await login("manager@demo.test");
  student = await login("student@demo.test");
  cempaka = (await Property.findOne({ where: { name: "Kolej Kediaman Cempaka" } }))!.id;
  residensi = (await Property.findOne({ where: { name: "Residensi Taman Ilmu" } }))!.id;
});

describe("360° tours", () => {
  test("arrows join panoramas of the same place, and visitors get them", async () => {
    const hall = (await attach("property", cempaka, "Hall")).body.data;
    const kitchen = (await attach("property", cempaka, "Kitchen")).body.data;
    expect(hall).toMatchObject({ links: [], smallUrl: null });

    const link = { toId: kitchen.id, yaw: -92.5, pitch: 4 };
    const saved = await setLinks(hall.id, [link]);
    expect(saved.status).toBe(200);
    expect(saved.body.data.links).toEqual([link]);

    const seen = (await publicPage(cempaka)).media.find((m: any) => m.id === hall.id);
    expect(seen.links).toEqual([link]);

    // Changing the caption keeps the arrows, and says so
    const renamed = await call("PATCH", `/v1/media/${hall.id}`, { token: admin, uni: demo, body: { caption: "Main hall" } });
    expect(renamed.body.data).toMatchObject({ caption: "Main hall", links: [link] });

    // Saving again replaces them
    expect((await setLinks(hall.id, [{ ...link, yaw: 10 }])).body.data.links).toEqual([{ ...link, yaw: 10 }]);
    expect(await MediaLink.count({ where: { fromMediaId: hall.id } })).toBe(1);

    // Removing a panorama removes the arrows to it
    expect((await call("DELETE", `/v1/media/${kitchen.id}`, { token: admin, uni: demo })).status).toBe(200);
    expect((await publicPage(cempaka)).media.find((m: any) => m.id === hall.id).links).toEqual([]);
  });

  test("arrows that make no sense are refused", async () => {
    const a = (await attach("property", cempaka, "A")).body.data;
    const b = (await attach("property", cempaka, "B")).body.data;
    const elsewhere = (await attach("property", residensi, "Elsewhere")).body.data;
    const photo = (await attach("property", cempaka, "Photo", { kind: "photo" })).body.data;
    const to = (toId: string) => ({ toId, yaw: 0, pitch: 0 });

    for (const links of [[to(a.id)], [to(b.id), to(b.id)], [to(elsewhere.id)], [to(photo.id)], [to(crypto.randomUUID())]]) {
      const res = await setLinks(a.id, links);
      expect(res.status).toBe(400);
      expect(res.body.error.fields.links).toBeString();
    }
    expect((await setLinks(a.id, [{ toId: b.id, yaw: 200, pitch: 0 }])).status).toBe(400);

    const fromPhoto = await setLinks(photo.id, [to(a.id)]);
    expect(fromPhoto.status).toBe(400);
    expect(fromPhoto.body.error.code).toBe("NOT_A_PANORAMA");
    expect((await setLinks(crypto.randomUUID(), [])).status).toBe(404);
  });

  test("only admins of the university set them", async () => {
    const a = (await attach("property", cempaka, "A")).body.data;
    expect((await setLinks(a.id, [], manager)).status).toBe(403);
    expect((await setLinks(a.id, [], student)).status).toBe(403);
    const other = await call("PUT", `/v1/media/${a.id}/links`, { token: admin, uni: await uniId("kolej-contoh"), body: { links: [] } });
    expect([403, 404]).toContain(other.status);
  });

  test("a large panorama keeps a smaller copy, deleted along with it", async () => {
    const made = await attach("property", cempaka, "Big", { smallKey: await upload() });
    expect(made.status).toBe(201);
    const { id, url, smallUrl } = made.body.data;
    expect(smallUrl).not.toBe(url);
    expect((await app.handle(new Request(smallUrl))).status).toBe(200);

    await call("DELETE", `/v1/media/${id}`, { token: admin, uni: demo });
    expect((await app.handle(new Request(url))).status).toBe(404);
    expect((await app.handle(new Request(smallUrl))).status).toBe(404);

    const photo = await attach("property", cempaka, "Photo", { kind: "photo", smallKey: await upload() });
    expect(photo.status).toBe(400);
    expect(photo.body.error.fields.smallKey).toBeString();
    const unknown = await attach("property", cempaka, "Big", { smallKey: `${demo}/media/${crypto.randomUUID()}/x.png` });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.fields.smallKey).toBeString();
  });

  test("a residence shows the panoramas of its room types, but not their photos", async () => {
    const offered = (await publicPage(cempaka)).roomTypes[0];
    expect(offered.panoramas).toEqual([]);
    const type = (await RoomType.findByPk(offered.id))!;
    const room = (await attach("room_type", type.id, "By the window")).body.data;
    await attach("room_type", type.id, "Just a photo", { kind: "photo" });

    const visitor = (await publicPage(cempaka)).roomTypes.find((t: any) => t.id === type.id);
    expect(visitor.panoramas.map((m: any) => m.id)).toEqual([room.id]);
    const signedIn = await call("GET", `/v1/properties/${cempaka}`, { token: student, uni: demo });
    expect(signedIn.body.data.roomTypes.find((t: any) => t.id === type.id).panoramas).toHaveLength(1);
  });
});
