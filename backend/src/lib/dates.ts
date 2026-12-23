// Calendar dates are `YYYY-MM-DD` strings, so they compare with < and >.

/** Today's date in a timezone. */
export const todayIn = (timezone: string, now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: timezone });

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The last day of a date's month. */
export function endOfMonth(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10);
}

/** `2027-03-01` → `March 2027` */
export const monthName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });

/** `2026-12-29` → `29 December 2026` */
export const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", dateStyle: "long" });
