import type { Transaction } from "sequelize";
import type { RequestMeta } from "../middleware/request-meta";
import { AuditLog, Notification, type University, type User } from "../models";

export interface ActorContext {
  /** Null when the system did it by itself, such as a payment deadline passing. */
  user: User | null;
  university?: University;
  meta: Omit<RequestMeta, "requestId"> & { requestId: string | null };
}

/** Records who changed what. Call it inside the same transaction as the change. */
export async function audit(
  ctx: ActorContext,
  entry: { action: string; entityType: string; entityId?: string | null; changes?: Record<string, unknown> },
  transaction?: Transaction,
) {
  await AuditLog.create(
    {
      universityId: ctx.university?.id ?? null,
      actorId: ctx.user?.id ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      changes: entry.changes ?? {},
      ip: ctx.meta.ip,
      userAgent: ctx.meta.userAgent,
      requestId: ctx.meta.requestId,
    },
    { transaction },
  );
}

/** `{ field: [before, after] }` for each listed field that changed; by default every field in `after`. */
export function diff<T extends object>(before: T, after: Partial<T>, fields = Object.keys(after) as (keyof T)[]) {
  const changes: Record<string, [unknown, unknown]> = {};
  for (const field of fields) {
    if (!(field in after)) continue;
    const a = before[field];
    const b = after[field];
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[field as string] = [a, b];
  }
  return changes;
}

export async function notify(
  userId: string,
  universityId: string | null,
  n: { type: string; title: string; body?: string; link?: string | null },
  transaction?: Transaction,
) {
  await Notification.create({ userId, universityId, ...n }, { transaction });
}
