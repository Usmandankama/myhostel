import { Elysia, t } from "elysia";
import { Op, type WhereOptions } from "sequelize";
import { DateTime, Uuid, listQuery, pageOf, paginate, errorResponses } from "../../lib/http";
import { ADMIN, auth } from "../../middleware/auth";
import { AuditLog, User } from "../../models";
import { AuditLogSchema, toAuditLog } from "./schemas";

export const auditRoutes = new Elysia({ prefix: "/audit-log", tags: ["Audit log"] })
  .use(auth)
  .guard({ response: errorResponses })
  .get(
    "",
    async ({ university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const where: WhereOptions<AuditLog> = { universityId: university.id };
      if (query.entityType) where.entityType = query.entityType;
      if (query.entityId) where.entityId = query.entityId;
      if (query.actorId) where.actorId = query.actorId;
      if (query.action) where.action = query.action;
      if (query.from || query.to) {
        where.createdAt = {
          ...(query.from && { [Op.gte]: new Date(query.from) }),
          ...(query.to && { [Op.lt]: new Date(query.to) }),
        };
      }
      const { rows, count } = await AuditLog.findAndCountAll({
        where,
        include: [{ model: User, as: "actor", attributes: ["id", "name", "email"] }],
        order: [["createdAt", "DESC"]],
        limit,
        offset,
      });
      return { data: rows.map(toAuditLog), page: { page, pageSize, total: count } };
    },
    {
      member: ADMIN,
      query: t.Object({
        ...listQuery,
        entityType: t.Optional(t.String({ maxLength: 50 })),
        entityId: t.Optional(Uuid),
        actorId: t.Optional(Uuid),
        action: t.Optional(t.String({ maxLength: 80 })),
        from: t.Optional(DateTime),
        to: t.Optional(DateTime),
      }),
      response: pageOf(AuditLogSchema),
      detail: { summary: "Who changed what, and when, newest first" },
    },
  );
