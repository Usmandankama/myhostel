import { env } from "../../config/env";
import { ApiError } from "../../lib/errors";
import type { NearbyKind, NearbyPlace } from "../../models";

// Looks up what's around a residence on OpenStreetMap, through an Overpass API server.
// The public server is shared and meant for people, not for bulk or automated use. So only staff trigger a
// lookup, the result is stored on the property, and visitors never cause one.

const RAIL_M = 10_000;
const BUS_M = 1_000;
const UNIVERSITY_M = 5_000;
const GROCERY_M = 2_000;

/** How many of each to keep, nearest first. Bus stops are everywhere, so they don't crowd out stations. */
const KEEP = { rail: 3, bus: 2, university: 4, grocery: 5 };

// Two tries have to fit in one HTTP request
const TRIES = 2;
const TIMEOUT_MS = 10_000;
const RETRY_WAIT_MS = 1_500;

export interface OsmElement {
  lat?: number;
  lon?: number;
  /** Buildings and grounds come with their middle instead. */
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function overpassQuery(lat: number, lng: number) {
  const around = (m: number) => `(around:${m},${lat},${lng})`;
  return `[out:json][timeout:9];
nwr["railway"~"^(station|halt)$"]["name"]${around(RAIL_M)};out tags center;
nwr["highway"="bus_stop"]["name"]${around(BUS_M)};out tags center;
nwr["amenity"~"^(university|college)$"]["name"]${around(UNIVERSITY_M)};out tags center;
nwr["shop"~"^(supermarket|convenience|grocery|greengrocer)$"]["name"]${around(GROCERY_M)};out tags center;`;
}

/** Straight-line distance in metres. */
export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

function kindOf(tags: Record<string, string>): NearbyKind | null {
  if (tags.railway) {
    if (tags.disused === "yes" || tags.abandoned === "yes") return null;
    // What the line calls itself beats the general station type
    const line = [tags.name, tags.network, tags.line, tags.operator].join(" ");
    if (/\bMRT\b/i.test(line)) return "mrt";
    if (/\bLRT\b/i.test(line) || tags.station === "light_rail") return "lrt";
    if (/monorail/i.test(line) || tags.station === "monorail") return "monorail";
    if (tags.station === "subway") return "metro";
    return "train";
  }
  if (tags.highway === "bus_stop") return "bus";
  if (tags.amenity === "university" || tags.amenity === "college") return "university";
  if (tags.shop) return "grocery";
  return null;
}

const groupOf = (kind: NearbyKind): keyof typeof KEEP =>
  kind === "bus" || kind === "university" || kind === "grocery" ? kind : "rail";

/** The nearest few places of each group, once per name. */
export function pickNearby(elements: OsmElement[], lat: number, lng: number): NearbyPlace[] {
  const found: NearbyPlace[] = [];
  for (const el of elements) {
    const at = el.center ?? (el.lat !== undefined && el.lon !== undefined ? { lat: el.lat, lon: el.lon } : null);
    const name = el.tags?.name?.trim();
    const kind = el.tags && kindOf(el.tags);
    if (!at || !name || !kind) continue;
    found.push({ kind, name: name.slice(0, 150), lat: at.lat, lng: at.lon, distanceM: distanceM(lat, lng, at.lat, at.lon) });
  }
  found.sort((a, b) => a.distanceM - b.distanceM);

  const seen = new Set<string>();
  const left = { ...KEEP };
  return found.filter((p) => {
    const group = groupOf(p.kind);
    const key = `${p.kind}:${p.name.toLowerCase()}`;
    if (left[group] === 0 || seen.has(key)) return false;
    seen.add(key);
    left[group] -= 1;
    return true;
  });
}

async function askOverpass(query: string): Promise<OsmElement[]> {
  const res = await fetch(env.overpassUrl, {
    method: "POST",
    headers: { "user-agent": "residence-nearby/1.0", accept: "application/json" },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // A server that ran out of time or memory still answers 200: with an HTML page, or with a `remark` and part of the data
  const body = (await res.json()) as { elements?: OsmElement[]; remark?: string };
  if (!body.elements || body.remark) throw new Error(body.remark ?? "no elements in the answer");
  return body.elements;
}

export async function findNearby(lat: number, lng: number): Promise<NearbyPlace[]> {
  const query = overpassQuery(lat, lng);
  for (let attempt = 1; ; attempt++) {
    try {
      return pickNearby(await askOverpass(query), lat, lng);
    } catch (e) {
      console.warn(`Nearby lookup, try ${attempt} of ${TRIES}: ${e instanceof Error ? e.message : e}`);
      if (attempt === TRIES) {
        throw new ApiError(503, "MAP_SERVICE_BUSY", "The map service is busy right now. Nothing was changed; try again in a few minutes.");
      }
      await Bun.sleep(RETRY_WAIT_MS);
    }
  }
}
