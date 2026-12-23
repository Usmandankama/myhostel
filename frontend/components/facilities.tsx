const ICONS = {
  wifi: <><path d="M2.5 8a11 11 0 0115 0M5 10.9a7.2 7.2 0 0110 0M7.5 13.7a3.6 3.6 0 015 0" /><path d="M10 16.2h.01" /></>,
  aircon: <path d="M10 2.5v15M3.5 6.2l13 7.6M16.5 6.2l-13 7.6M7.8 3.8L10 5.6l2.2-1.8M7.8 16.2L10 14.4l2.2 1.8" />,
  laundry: <><rect x="3.5" y="2.5" width="13" height="15" rx="2" /><circle cx="10" cy="11.5" r="3.6" /><path d="M6.2 5.4h.01M8.8 5.4h.01" /></>,
  study: <path d="M10 5.2C8.2 3.9 5.9 3.6 3 3.8v11.4c2.9-.2 5.2.1 7 1.4 1.8-1.3 4.1-1.6 7-1.4V3.8c-2.9-.2-5.2.1-7 1.4zm0 0v11.4" />,
  gym: <path d="M6 5.5v9M3.2 7.5v5M14 5.5v9M16.8 7.5v5M6 10h8" />,
  pool: <path d="M2.5 13c1.3 0 1.3 1 2.5 1s1.3-1 2.5-1 1.3 1 2.5 1 1.3-1 2.5-1 1.3 1 2.5 1 1.3-1 2.5-1M7 10.5V4.8a1.8 1.8 0 013.6 0M13 10.5V4.8a1.8 1.8 0 013.6 0M7 7.5h6" />,
  food: <path d="M5 2.5v4.2a2 2 0 004 0V2.5M7 2.5v15M14.8 17.5v-15c-2 .8-3 3-3 6.2 0 1.6 1 2.5 3 2.5" />,
  transport: <><rect x="3.5" y="3" width="13" height="11.5" rx="2" /><path d="M3.5 9.5h13M6 14.5v2.2M14 14.5v2.2M6.7 12h.01M13.3 12h.01" /></>,
  parking: <><rect x="3" y="3" width="14" height="14" rx="3" /><path d="M8 14V6.2h2.6a2.4 2.4 0 010 4.8H8" /></>,
  security: <path d="M10 2.5l6 2.2v4.6c0 3.8-2.4 6.6-6 8.2-3.6-1.6-6-4.4-6-8.2V4.7z" />,
  bathroom: <path d="M3 10.5h14v1.7a3.8 3.8 0 01-3.8 3.8H6.8A3.8 3.8 0 013 12.2zM5 10.5V5a2 2 0 013.9-.6M6.5 16v1.5M13.5 16v1.5" />,
  other: <path d="M4.5 10.5l3.5 3.5 7.5-8" />,
};

/** Amenities are free text, so the icon goes by words in the label. First match wins, and is also the order on cards. */
const MATCH: [keyof typeof ICONS, RegExp][] = [
  ["wifi", /wi-?fi|internet/i],
  // Before air-con: "Air-conditioned study room" is a study room, not air-con in the rooms
  ["study", /study|library/i],
  ["aircon", /air-?\s?con/i],
  ["laundry", /laundry|washing|washer|dryer/i],
  ["bathroom", /bath|shower/i],
  ["food", /cafeteria|kitchen|pantry|food|canteen/i],
  ["gym", /gym|fitness/i],
  ["pool", /pool/i],
  ["transport", /shuttle|bus/i],
  ["parking", /parking/i],
  ["security", /security|guard|card access|cctv/i],
];
/** What people look for first; the rest follow in the order staff wrote them. */
const FIRST: (keyof typeof ICONS)[] = ["wifi", "aircon", "laundry"];

const iconOf = (label: string) => MATCH.find(([, re]) => re.test(label))?.[0] ?? "other";
const rank = (label: string) => (FIRST.indexOf(iconOf(label)) + FIRST.length + 1) % (FIRST.length + 1);

export function FacilityIcon({ label, size = 18 }: { label: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[iconOf(label)]}
    </svg>
  );
}

/** A residence's facilities as small labels, for cards. Shows `max` and counts the rest. */
export function Facilities({ items, max = 4 }: { items: string[]; max?: number }) {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  // "+1 more" takes as much room as the one it hides
  const shown = sorted.length === max + 1 ? sorted : sorted.slice(0, max);
  const rest = sorted.slice(shown.length);
  return (
    <ul className="facilities" aria-label="Facilities">
      {shown.map((a) => <li key={a} className="badge"><FacilityIcon label={a} size={14} />{a}</li>)}
      {rest.length > 0 && <li className="badge" title={rest.join(", ")}>+{rest.length} more</li>}
    </ul>
  );
}
