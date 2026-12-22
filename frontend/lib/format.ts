/** 68000 → "RM 680" (or "RM 680.50") */
export function rm(sen: number | null | undefined) {
  if (sen === null || sen === undefined) return "—";
  const ringgit = sen / 100;
  return `RM ${ringgit.toLocaleString("en-MY", { minimumFractionDigits: sen % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** "680.50" → 68050; empty → undefined */
export function toSen(value: FormDataEntryValue | null | undefined) {
  const s = String(value ?? "").trim();
  if (!s) return undefined;
  return Math.round(Number(s) * 100);
}

export function date(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** Money is still owed after the last day to pay (`YYYY-MM-DD`). */
export const isOverdue = (i: { balanceSen: number; dueOn: string }) => i.balanceSen > 0 && i.dueOn < new Date().toLocaleDateString("en-CA");

/** "March 2027" for a whole month, otherwise "15 Mar 2027 to 31 Mar 2027". */
export function periodName(start: string, end: string) {
  const [y, m] = start.split("-").map(Number);
  const whole = start.endsWith("-01") && end === `${start.slice(0, 8)}${new Date(y!, m!, 0).getDate()}`;
  return whole ? new Date(y!, m! - 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : `${date(start)} to ${date(end)}`;
}

/** What an invoice is for. */
export const invoiceName = (i: { kind: string; periodStart: string | null; periodEnd: string | null }) =>
  i.kind === "rent" && i.periodStart && i.periodEnd ? `Rent, ${periodName(i.periodStart, i.periodEnd)}` : "Deposit and reservation fee";

export function dateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Whole days from today until a `YYYY-MM-DD` date; negative once it has passed. */
export const daysUntil = (day: string) => Math.round((Date.parse(day) - Date.parse(new Date().toLocaleDateString("en-CA"))) / 86_400_000);

/** How long until a moment: "61 h", "4 days" or "25 min". */
export function timeLeft(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours <= 72 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

/** "Aina Rahman" → "AR" */
export function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words.at(-1)![0] : "")).toUpperCase();
}

export const perPeriod = (p: string) => ({ month: "/ month", semester: "/ semester", session: "/ session" })[p] ?? `/ ${p}`;

export const label = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** FormData → a plain object of trimmed strings, dropping empty ones. */
export function formValues(form: HTMLFormElement) {
  const out: Record<string, string> = {};
  for (const [k, v] of new FormData(form)) {
    if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
  }
  return out;
}
