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

export function dateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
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
