import { beforeAll, describe, expect, test } from "bun:test";
import { Property, University } from "../src/models";
import { call, uniId } from "./helpers";

let demo: string;
let cempaka: string;
let kolejLama: string; // inactive

const propertyId = async (name: string) => (await Property.findOne({ where: { name } }))!.id;

beforeAll(async () => {
  demo = await uniId("demo");
  cempaka = await propertyId("Kolej Kediaman Cempaka");
  kolejLama = await propertyId("Kolej Lama");
});

describe("browsing without signing in", () => {
  test("lists active universities", async () => {
    const res = await call("GET", "/v1/public/universities");
    expect(res.status).toBe(200);
    expect(res.body.data.map((u: any) => u.slug)).toContain("demo");
  });

  test("lists active residences only, with their university and no staff details", async () => {
    const res = await call("GET", "/v1/public/properties?pageSize=100");
    expect(res.status).toBe(200);
    const names = res.body.data.map((p: any) => p.name);
    expect(names).toContain("Kolej Kediaman Cempaka");
    expect(names).not.toContain("Kolej Lama");
    const one = res.body.data.find((p: any) => p.id === cempaka);
    expect(one.university).toEqual({ id: demo, slug: "demo", name: expect.any(String) });
    expect(one.manager).toBeUndefined();
    expect(one.status).toBeUndefined();
  });

  test("filters by university and search text", async () => {
    const other = await call("GET", `/v1/public/properties?university=${crypto.randomUUID()}`);
    expect(other.body.data).toEqual([]);
    const res = await call("GET", `/v1/public/properties?university=${demo}&q=cempaka`);
    expect(res.body.data.map((p: any) => p.id)).toEqual([cempaka]);
  });

  test("shows one residence with its rooms on offer", async () => {
    const res = await call("GET", `/v1/public/properties/${cempaka}`);
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Kolej Kediaman Cempaka");
    expect(Array.isArray(res.body.data.roomTypes)).toBe(true);
    expect(Array.isArray(res.body.data.blocks)).toBe(true);
    expect(res.body.data.manager).toBeUndefined();
  });

  test("hides inactive residences", async () => {
    const res = await call("GET", `/v1/public/properties/${kolejLama}`);
    expect(res.status).toBe(404);
  });

  test("hides residences of suspended universities", async () => {
    const uni = await University.findByPk(demo);
    await uni!.update({ status: "suspended" });
    try {
      expect((await call("GET", `/v1/public/properties/${cempaka}`)).status).toBe(404);
      const list = await call("GET", "/v1/public/properties?pageSize=100");
      expect(list.body.data.map((p: any) => p.id)).not.toContain(cempaka);
      const unis = await call("GET", "/v1/public/universities");
      expect(unis.body.data.map((u: any) => u.id)).not.toContain(demo);
    } finally {
      await uni!.update({ status: "active" });
    }
  });

  test("lists room types on offer, cheapest first", async () => {
    const res = await call("GET", `/v1/public/room-types?university=${demo}&sort=basePriceSen`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    const prices = res.body.data.map((t: any) => t.basePriceSen);
    expect(prices).toEqual([...prices].sort((a: number, b: number) => a - b));
    expect(res.body.data[0].university.id).toBe(demo);
  });

  test("everything else still needs a sign-in", async () => {
    expect((await call("GET", "/v1/properties")).status).toBe(401);
    expect((await call("GET", `/v1/properties/${cempaka}`)).status).toBe(401);
  });
});
