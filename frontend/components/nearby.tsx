import type { PropertyDetail } from "@/lib/listing";

export type NearbyPlace = NonNullable<PropertyDetail["data"]>["data"]["nearby"][number];
type Kind = NearbyPlace["kind"];

const GROUPS: { id: string; title: string; kinds: Kind[]; none?: string }[] = [
  { id: "transit", title: "MRT, LRT and trains", kinds: ["mrt", "lrt", "monorail", "metro", "train"], none: "No station within 10 km" },
  { id: "bus", title: "Bus stops", kinds: ["bus"] },
  { id: "university", title: "Universities", kinds: ["university"] },
  { id: "grocery", title: "Groceries", kinds: ["grocery"] },
];
const KIND_LABEL: Partial<Record<Kind, string>> = { mrt: "MRT", lrt: "LRT", monorail: "Monorail", metro: "Metro", train: "Train" };

/** Which colour a place has, on the map and in the list. */
export const nearbyGroup = (kind: Kind) => GROUPS.find((g) => g.kinds.includes(kind))!.id;

export const distance = (m: number) => (m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1)} km`);

/** What's around a residence, by group. With `from`, each place links to directions from there. */
export function NearbyList({ places, from }: { places: NearbyPlace[]; from?: { lat: number; lng: number } }) {
  return (
    <div className="stack" style={{ ["--gap" as string]: "14px" }}>
      <div className="nearby">
        {GROUPS.map((g) => {
          const own = places.filter((p) => g.kinds.includes(p.kind));
          if (!own.length && !g.none) return null;
          return (
            <div key={g.id} className="stack" style={{ ["--gap" as string]: "8px" }}>
              <h3><span className={`near-dot ${g.id}`} aria-hidden="true" />{g.title}</h3>
              {own.length === 0 ? <span className="small muted">{g.none}</span> : (
                <ul>
                  {own.map((p) => {
                    const name = <>{p.name}{KIND_LABEL[p.kind] && <span className="muted"> · {KIND_LABEL[p.kind]}</span>}</>;
                    return (
                      <li key={`${p.kind}:${p.name}`}>
                        {from ? (
                          <a href={`https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${p.lat},${p.lng}`} target="_blank" rel="noreferrer" title="Directions in Google Maps">{name}</a>
                        ) : <span>{name}</span>}
                        <span className="muted">{distance(p.distanceM)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <span className="small muted">
        Distances are in a straight line; the way there is longer. Places from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.
      </span>
    </div>
  );
}
