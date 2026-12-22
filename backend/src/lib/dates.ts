// Calendar dates are `YYYY-MM-DD` strings, so they compare with < and >.

/** Today's date in a timezone. */
export const todayIn = (timezone: string, now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: timezone });

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** `2026-12-29` → `29 December 2026` */
export const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", dateStyle: "long" });
