import { t, type TSchema } from "elysia";
import type { Order } from "sequelize";
import { badRequest } from "./errors";

export const dataOf = <T extends TSchema>(schema: T) => t.Object({ data: schema });

export const PageMeta = t.Object({
  page: t.Integer(),
  pageSize: t.Integer(),
  total: t.Integer(),
});

export const pageOf = <T extends TSchema>(schema: T) => t.Object({ data: t.Array(schema), page: PageMeta });

// ---------- Errors ----------
// Declared on every route so the typed client knows the error body:
// `if (error) error.value.error.code`

export const ErrorSchema = t.Object({
  error: t.Object({
    code: t.String(),
    message: t.String(),
    fields: t.Record(t.String(), t.String()),
    requestId: t.String(),
  }),
});

export const errorResponses = {
  400: ErrorSchema,
  401: ErrorSchema,
  403: ErrorSchema,
  404: ErrorSchema,
  409: ErrorSchema,
  429: ErrorSchema,
  500: ErrorSchema,
};

export const Ok = dataOf(t.Object({ ok: t.Literal(true) }));
export const ok = { data: { ok: true as const } };

// ---------- Common field schemas ----------

export const Uuid = t.String({ format: "uuid" });
export const IdParams = t.Object({ id: Uuid });
export const DateTime = t.String({ format: "date-time" });
export const Email = t.String({ format: "email", maxLength: 254 });
export const Password = t.String({ minLength: 8, maxLength: 128 });
/** A calendar date with no time, `YYYY-MM-DD`. Check it with `isRealDate` too. */
export const DateOnly = t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$", examples: ["2027-02-01"] });
/** Whole sen, at most RM 1,000,000. */
export const Sen = t.Integer({ minimum: 0, maximum: 100_000_000 });

/** `2027-02-30` matches the pattern but isn't a date. */
export function isRealDate(value: string) {
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/**
 * One of a fixed list of strings, such as a role or status. Use this, never `t.UnionEnum`:
 * Elysia 1.4 fills an omitted `t.Optional(t.UnionEnum(...))` with the list's first value,
 * in queries and bodies alike, so a filter or a partial update would silently get one.
 */
export const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  t.Union(values.map((v) => t.Literal(v))) as unknown as TSchema & { static: T[number] };

export const iso = (d: Date) => d.toISOString();
export const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);

// ---------- Lists: ?page=1&pageSize=20&sort=-createdAt&q= ----------

export const listQuery = {
  page: t.Optional(t.Numeric({ minimum: 1, default: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100, default: 20 })),
  sort: t.Optional(t.String({ maxLength: 50 })),
};
export const searchQuery = { q: t.Optional(t.String({ maxLength: 100 })) };

export function paginate(query: { page?: number; pageSize?: number }) {
  const page = query.page ?? 1;
  const pageSize = Math.min(query.pageSize ?? 20, 100);
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

/**
 * Turns `sort=-createdAt` into a Sequelize order. `allowed` maps the public field name
 * to the model attribute (or a column path for included models).
 */
export function parseSort(
  sort: string | undefined,
  allowed: Record<string, string | string[]>,
  fallback: Order,
): Order {
  if (!sort) return fallback;
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  const column = allowed[field];
  if (!column) {
    throw badRequest("VALIDATION_FAILED", "This list can't be sorted that way.", {
      sort: `Use one of: ${Object.keys(allowed).join(", ")} (prefix with - for descending).`,
    });
  }
  return [[...(Array.isArray(column) ? column : [column]), desc ? "DESC" : "ASC"] as any];
}

/** Escapes % and _ so user text is matched literally in ILIKE. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
