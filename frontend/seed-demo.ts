// Fills Universiti Demo with 4 fully set-up residences for a testing session: locations, blocks, room types,
// rooms, head leases, photos (demo-assets/photos, credits in demo-assets/CREDITS.md) and announcements.
// It goes through the API as admin@demo.test, so every write is validated and audited like a real one.
// Safe to run again: anything that already exists (matched by name) is left as it is.
//
//   (API running on :4000, after `bun run db:seed` in backend)
//   cd frontend
//   bun run seed:demo
//
// Docker runs it by itself on every `docker compose up` (the "demo" service in docker-compose.yml).

import { treaty } from "@elysiajs/eden";
import { join } from "node:path";
import type { App } from "../backend/src/index";

const API_URL = process.env.API_URL ?? "http://localhost:4000";
const EMAIL = process.env.SEED_EMAIL ?? "admin@demo.test";
const PASSWORD = process.env.SEED_PASSWORD ?? "password123";
const UNIVERSITY = process.env.SEED_UNIVERSITY ?? "demo";
const PHOTOS = join(import.meta.dir, "demo-assets", "photos");

type Gender = "male" | "female" | "mixed";
type RoomStatus = "available" | "occupied" | "maintenance" | "blocked";
type Period = "month" | "semester" | "session";

// ---------- What to create ----------

const ROOM_TYPES: { name: string; capacity: number; priceSen: number; period: Period; amenities: string[]; description: string; photos: [string, string][] }[] = [
  { name: "Single standard", capacity: 1, priceSen: 42000, period: "month", amenities: ["Wi-Fi", "Desk", "Wardrobe", "Ceiling fan"], description: "A single room with a shared bathroom on each floor.", photos: [["taman-universiti-single-room", "Single standard room"]] },
  { name: "Single en-suite", capacity: 1, priceSen: 65000, period: "month", amenities: ["Private bathroom", "Wi-Fi", "Desk"], description: "", photos: [["taman-universiti-desk", "Desk and storage"], ["taman-universiti-bathroom", "En-suite bathroom"]] },
  { name: "Twin shared", capacity: 2, priceSen: 120000, period: "semester", amenities: ["Wi-Fi", "Shared bathroom"], description: "", photos: [["kenanga-twin-room", "Twin room"]] },
  { name: "Quad shared", capacity: 4, priceSen: 90000, period: "semester", amenities: ["Wi-Fi", "Shared bathroom", "Lockers"], description: "", photos: [["kenanga-twin-room-2", "Shared room"]] },
  { name: "Studio", capacity: 1, priceSen: 98000, period: "month", amenities: ["Kitchenette", "Private bathroom", "Air-conditioning", "Wi-Fi"], description: "Self-contained studio for postgraduates: kitchenette, bathroom and a work desk.", photos: [["seroja-studio", "Studio with kitchenette"]] },
  { name: "Twin en-suite", capacity: 2, priceSen: 54000, period: "month", amenities: ["Private bathroom", "Air-conditioning", "Wi-Fi"], description: "Two beds and a bathroom shared by the two of you. Price is per bed.", photos: [["mutiara-twin-room", "Twin en-suite room"]] },
];

interface RoomPlan { type: string; floors: number; perFloor: number; overrideSen?: number }
interface PropertyPlan {
  name: string;
  campus: string;
  address: string;
  lat: number;
  lng: number;
  ownershipType: "owned" | "leased";
  managedByManager?: boolean;
  amenities: string[];
  description: string;
  blocks: { name: string; code: string; gender: Gender; rooms: RoomPlan[] }[];
  lease?: { landlordName: string; landlordContact: string; startDate: string; endDate: string; monthlyRentSen: number };
  photos: [string, string][];
  announcement: { title: string; body: string };
}

const PROPERTIES: PropertyPlan[] = [
  {
    name: "Kolej Kenanga",
    campus: "Main campus",
    address: "Jalan Kenanga 3, Universiti Demo, 81310 Skudai, Johor",
    lat: 1.5634,
    lng: 103.6418,
    ownershipType: "owned",
    managedByManager: true,
    amenities: ["Wi-Fi", "Air-conditioned study room", "Laundry", "Surau", "Cafeteria", "24h card access"],
    description:
      "Kolej Kenanga is the largest undergraduate college on the main campus, a five-minute walk from the Faculty of Engineering. " +
      "Female and male students live in separate blocks around a shared courtyard with a cafeteria and a surau.\n\n" +
      "Most rooms are twin shared; a few singles are kept for final-year students.",
    blocks: [
      { name: "Block A", code: "KA", gender: "female", rooms: [{ type: "Twin shared", floors: 3, perFloor: 4 }, { type: "Single standard", floors: 1, perFloor: 2 }] },
      { name: "Block B", code: "KB", gender: "male", rooms: [{ type: "Twin shared", floors: 3, perFloor: 4 }, { type: "Quad shared", floors: 1, perFloor: 2 }] },
    ],
    photos: [["kenanga-exterior", "Block A from the courtyard"], ["kenanga-twin-room", "Twin room"], ["kenanga-lounge", "Common room"], ["kenanga-twin-room-2", "Twin room, Block B"]],
    announcement: {
      title: "Water supply interruption on Saturday",
      body: "Water supply to Block A and Block B will be cut from 9am to 1pm this Saturday for tank cleaning. Please store some water the night before.",
    },
  },
  {
    name: "Residensi Taman Universiti",
    campus: "Main campus",
    address: "28 Jalan Pendidikan 5, Taman Universiti, 81300 Skudai, Johor",
    lat: 1.5355,
    lng: 103.6285,
    ownershipType: "leased",
    amenities: ["Wi-Fi", "Shuttle to campus", "Gym", "Pantry", "Security guard"],
    description:
      "Apartment blocks in Taman Universiti leased by the university, ten minutes from campus by the free shuttle. " +
      "Shops, clinics and food courts are within walking distance.",
    blocks: [
      { name: "Wing A", code: "TA", gender: "female", rooms: [{ type: "Single standard", floors: 2, perFloor: 4 }, { type: "Single en-suite", floors: 1, perFloor: 3, overrideSen: 68000 }] },
      { name: "Wing B", code: "TB", gender: "male", rooms: [{ type: "Single standard", floors: 2, perFloor: 4 }, { type: "Single en-suite", floors: 1, perFloor: 3 }] },
    ],
    lease: { landlordName: "Pendidikan Realty Sdn Bhd (demo)", landlordContact: "leasing@pendidikan-realty.test · +60 7-555 0101", startDate: "2026-01-01", endDate: "2029-12-31", monthlyRentSen: 3800000 },
    photos: [["taman-universiti-exterior", "Street view"], ["taman-universiti-single-room", "Single standard room"], ["taman-universiti-desk", "Single en-suite desk"], ["taman-universiti-bathroom", "En-suite bathroom"]],
    announcement: { title: "Gym closed for maintenance", body: "The ground-floor gym is closed from Monday to Wednesday while the treadmills are serviced." },
  },
  {
    name: "Kolej Seroja (Postgraduate)",
    campus: "Main campus",
    address: "Persiaran Seroja, Universiti Demo, 81310 Skudai, Johor",
    lat: 1.5582,
    lng: 103.6312,
    ownershipType: "owned",
    amenities: ["Wi-Fi", "Kitchenette", "24h study area", "Parking", "Air-conditioning"],
    description:
      "Quiet studios and en-suite singles for postgraduate students, next to the main library. " +
      "Every studio has its own kitchenette; there is a 24-hour study area on the ground floor.",
    blocks: [{ name: "Seroja Court", code: "SC", gender: "mixed", rooms: [{ type: "Studio", floors: 3, perFloor: 3 }, { type: "Single en-suite", floors: 1, perFloor: 4 }] }],
    photos: [["seroja-exterior", "Seroja Court"], ["seroja-studio", "Studio"], ["seroja-studio-2", "Studio living area"], ["seroja-study-area", "24-hour study area"]],
    announcement: { title: "Quiet hours during exam weeks", body: "From the start of the exam period, quiet hours are 10pm to 8am every day. The study area stays open 24 hours." },
  },
  {
    name: "Mutiara Heights Student Suites",
    campus: "City campus",
    address: "12 Jalan Mutiara Emas 9, Taman Mount Austin, 81100 Johor Bahru, Johor",
    lat: 1.556,
    lng: 103.778,
    ownershipType: "leased",
    amenities: ["Wi-Fi", "Swimming pool", "Shuttle bus", "Gym", "Laundry", "24h security"],
    description:
      "Female-only student suites in Mount Austin for students at the city campus. " +
      "Twin en-suite rooms and four-bed shared rooms, with a pool, a recreation hall and a shuttle every 20 minutes at peak times.",
    blocks: [
      { name: "Tower Delima", code: "MD", gender: "female", rooms: [{ type: "Twin en-suite", floors: 3, perFloor: 4 }] },
      { name: "Tower Nilam", code: "MN", gender: "female", rooms: [{ type: "Twin en-suite", floors: 2, perFloor: 3 }, { type: "Quad shared", floors: 1, perFloor: 3 }] },
    ],
    lease: { landlordName: "Mutiara Emas Property Management (demo)", landlordContact: "office@mutiara-emas.test", startDate: "2025-07-01", endDate: "2028-06-30", monthlyRentSen: 5200000 },
    photos: [["mutiara-exterior", "Tower Delima"], ["mutiara-courtyard", "Courtyard"], ["mutiara-twin-room", "Twin en-suite room"], ["mutiara-bathroom", "Bathroom"], ["mutiara-rec-hall", "Recreation hall"]],
    announcement: { title: "Shuttle timetable for the new semester", body: "Shuttles to the city campus leave every 20 minutes from 7am to 10am and every 40 minutes after that. The last bus back leaves campus at 11pm." },
  },
];

/** Photos for the two residences that come with `db:seed`. */
const EXISTING_PHOTOS: Record<string, [string, string][]> = {
  "Kolej Kediaman Cempaka": [["cempaka-exterior", "Main entrance"], ["cempaka-room", "Single en-suite room"]],
  "Residensi Taman Ilmu": [["taman-ilmu-exterior", "Building entrance"]],
};

// ---------- Plumbing ----------

const log = (msg: string) => console.log(msg);
const errorOf = (e: unknown) => JSON.stringify((e as { value?: unknown })?.value ?? e);

async function must<T>(label: string, p: Promise<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${label} failed: ${errorOf(error)}`);
  return data as NonNullable<T>;
}

const login = await treaty<App>(API_URL).auth.login.post({ email: EMAIL, password: PASSWORD });
if (login.error) {
  console.error(`Couldn't sign in as ${EMAIL} at ${API_URL}: ${errorOf(login.error)}\nIs the API running, and has \`bun run db:seed\` been run?`);
  process.exit(1);
}
const token = login.data.data.accessToken;
const me = await must("GET /v1/me", treaty<App>(API_URL, { headers: { authorization: `Bearer ${token}` } }).v1.me.get());
const membership = me.data.memberships.find((m) => m.slug === UNIVERSITY && m.role === "uni_admin");
if (!membership) {
  console.error(`${EMAIL} isn't a uni_admin of "${UNIVERSITY}".`);
  process.exit(1);
}
const api = treaty<App>(API_URL, { headers: { authorization: `Bearer ${token}`, "x-university-id": membership.universityId } }).v1;
log(`Signed in as ${me.data.user.name}, adding demo data to ${membership.name}.`);

/**
 * Files kept on the API's disk upload through the API, at its public address. Inside Docker that address
 * (localhost) is this container, so go to the API we're already talking to. S3 links are left alone.
 */
function reachable(uploadUrl: string) {
  const { pathname, search, searchParams } = new URL(uploadUrl);
  return pathname.startsWith("/storage/") && searchParams.has("sig") ? `${API_URL}${pathname}${search}` : uploadUrl;
}

async function upload(file: string) {
  const blob = Bun.file(join(PHOTOS, `${file}.jpg`));
  if (!(await blob.exists())) throw new Error(`Missing photo ${file}.jpg in ${PHOTOS}`);
  const grant = (await must("POST /v1/uploads", api.uploads.post({ purpose: "media", fileName: `${file}.jpg`, contentType: "image/jpeg", sizeBytes: blob.size }))).data;
  const res = await fetch(reachable(grant.uploadUrl), { method: grant.method, headers: grant.headers, body: blob });
  if (!res.ok) throw new Error(`Uploading ${file}.jpg failed: ${res.status} ${await res.text()}`);
  return grant.key;
}

async function attachPhotos(ownerType: "property" | "room_type", ownerId: string, photos: [string, string][], startAt = 0) {
  for (const [i, [file, caption]] of photos.entries()) {
    const key = await upload(file);
    await must("POST /v1/media", api.media.post({ ownerType, ownerId, kind: "photo", key, caption, sortOrder: startAt + i }));
  }
}

// ---------- Room types ----------

const existingTypes = (await must("GET /v1/room-types", api["room-types"].get({ query: { pageSize: 100 } }))).data;
const typeId = new Map(existingTypes.map((t) => [t.name, t.id]));
for (const t of ROOM_TYPES) {
  let id = typeId.get(t.name);
  if (!id) {
    const created = await must(`Create room type ${t.name}`, api["room-types"].post({
      name: t.name, capacity: t.capacity, basePriceSen: t.priceSen, billingPeriod: t.period, amenities: t.amenities, description: t.description,
    }));
    id = created.data.id;
    typeId.set(t.name, id);
    log(`+ room type ${t.name}`);
  }
  const detail = (await must(`GET room type ${t.name}`, api["room-types"]({ id }).get())).data;
  if (detail.media.length === 0) {
    await attachPhotos("room_type", id, t.photos);
    log(`  + ${t.photos.length} photo(s) for ${t.name}`);
  }
}

// ---------- Properties ----------

const members = (await must("GET /v1/members", api.members.get({ query: { pageSize: 100 } }))).data;
const manager = members.find((m) => m.role === "property_manager" && m.status === "active");
const existing = (await must("GET /v1/properties", api.properties.get({ query: { pageSize: 100 } }))).data;
const announcements = (await must("GET /v1/announcements", api.announcements.get({ query: { pageSize: 100 } }))).data;

for (const plan of PROPERTIES) {
  if (existing.some((p) => p.name === plan.name)) {
    log(`= ${plan.name} already exists, left as it is`);
    continue;
  }
  const property = (await must(`Create ${plan.name}`, api.properties.post({
    name: plan.name,
    campus: plan.campus,
    address: plan.address,
    lat: plan.lat,
    lng: plan.lng,
    ownershipType: plan.ownershipType,
    amenities: plan.amenities,
    description: plan.description,
    status: "active",
    managerId: plan.managedByManager ? (manager?.id ?? null) : null,
  }))).data;
  log(`+ ${plan.name}`);

  let rooms = 0;
  for (const b of plan.blocks) {
    const block = (await must(`Block ${b.name}`, api.properties({ id: property.id }).blocks.post({ name: b.name, genderRestriction: b.gender }))).data;
    let n = 0;
    for (const r of b.rooms) {
      for (let floor = 1; floor <= r.floors; floor++) {
        for (let i = 1; i <= r.perFloor; i++) {
          n++;
          // A few rooms taken or out of action, so availability counts and filters have something to show
          const status: RoomStatus = n % 7 === 0 ? "occupied" : n % 11 === 0 ? "maintenance" : "available";
          const levelFloor = floor + (b.rooms.indexOf(r) > 0 ? b.rooms[0]!.floors : 0);
          await must(`Room ${b.code}`, api.rooms.post({
            blockId: block.id,
            roomTypeId: typeId.get(r.type)!,
            number: `${b.code}-${levelFloor}-${String(i).padStart(2, "0")}`,
            floor: levelFloor,
            status,
            priceOverrideSen: r.overrideSen ?? null,
          }));
          rooms++;
        }
      }
    }
  }
  log(`  + ${plan.blocks.length} block(s), ${rooms} rooms`);

  if (plan.lease) {
    await must(`Head lease for ${plan.name}`, api.properties({ id: property.id })["head-leases"].post({ ...plan.lease, documentKey: null }));
    log("  + head lease");
  }

  await attachPhotos("property", property.id, plan.photos);
  log(`  + ${plan.photos.length} photos`);

  if (!announcements.some((a) => a.title === plan.announcement.title)) {
    await must("Announcement", api.announcements.post({ ...plan.announcement, propertyId: property.id }));
    log("  + announcement");
  }
}

// ---------- Photos for the residences db:seed made ----------

for (const [name, photos] of Object.entries(EXISTING_PHOTOS)) {
  const p = existing.find((x) => x.name === name);
  if (!p) continue;
  const detail = (await must(`GET ${name}`, api.properties({ id: p.id }).get())).data;
  if (detail.media.length > 0) continue;
  await attachPhotos("property", p.id, photos);
  log(`+ ${photos.length} photo(s) for ${name}`);
}

// ---------- Stations, universities and groceries nearby ----------

// The public map service is sometimes full. That doesn't fail the seed: run it again later, or use
// "Find nearby places" on the residence's staff page.
const listed = (await must("GET /v1/properties", api.properties.get({ query: { pageSize: 100 } }))).data;
for (const p of listed) {
  if (p.lat === null || p.lng === null) continue;
  const detail = (await must(`GET ${p.name}`, api.properties({ id: p.id }).get())).data;
  if (detail.nearbyUpdatedAt) continue;
  const found = await api.properties({ id: p.id }).nearby.post();
  log(found.error ? `! no nearby places for ${p.name} yet: ${errorOf(found.error)}` : `+ ${found.data.data.nearby.length} nearby place(s) for ${p.name}`);
  await Bun.sleep(2000);
}

log("\nDone. Sign in at http://localhost:3000 (admin@demo.test, manager@demo.test or student@demo.test, password password123).");
