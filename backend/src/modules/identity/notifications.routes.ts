import { Elysia, t } from "elysia";
import { Op, type WhereOptions } from "sequelize";
import { notFound } from "../../lib/errors";
import { IdParams, PageMeta, dataOf, listQuery, paginate, errorResponses } from "../../lib/http";
import { auth } from "../../middleware/auth";
import { Notification } from "../../models";
import { NotificationSchema, toNotification } from "./schemas";

// A user's notifications for the current university, plus any that aren't tied to one.
const scope = (userId: string, universityId: string): WhereOptions => ({
  userId,
  [Op.or]: [{ universityId }, { universityId: null }],
});

export const notificationRoutes = new Elysia({ prefix: "/notifications", tags: ["Notifications"] })
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ user, university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const where = scope(user.id, university.id);
      const [{ rows, count }, unreadCount] = await Promise.all([
        Notification.findAndCountAll({
          where: query.unread ? { ...where, readAt: null } : where,
          order: [["createdAt", "DESC"]],
          limit,
          offset,
        }),
        Notification.count({ where: { ...where, readAt: null } }),
      ]);
      return { data: rows.map(toNotification), page: { page, pageSize, total: count }, unreadCount };
    },
    {
      member: "any",
      query: t.Object({ ...listQuery, unread: t.Optional(t.BooleanString()) }),
      response: t.Object({ data: t.Array(NotificationSchema), page: PageMeta, unreadCount: t.Integer() }),
      detail: { summary: "Your notifications, newest first, with the unread count" },
    },
  )

  .post(
    "/:id/read",
    async ({ user, university, params }) => {
      const notification = await Notification.findOne({ where: { id: params.id, ...scope(user.id, university.id) } });
      if (!notification) throw notFound("This notification");
      if (!notification.readAt) await notification.update({ readAt: new Date() });
      return { data: toNotification(notification) };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(NotificationSchema),
      detail: { summary: "Mark one notification read" },
    },
  )

  .post(
    "/read-all",
    async ({ user, university }) => {
      const [updated] = await Notification.update(
        { readAt: new Date() },
        { where: { ...scope(user.id, university.id), readAt: null } },
      );
      return { data: { updated } };
    },
    {
      member: "any",
      response: dataOf(t.Object({ updated: t.Integer() })),
      detail: { summary: "Mark all your notifications read" },
    },
  );
