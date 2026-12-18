import { Elysia, t } from "elysia";
import { Op, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { forbidden, notFound } from "../../lib/errors";
import { IdParams, Ok, Uuid, dataOf, listQuery, ok, pageOf, paginate, errorResponses } from "../../lib/http";
import { STAFF, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Announcement, User, type Membership } from "../../models";
import { assertPropertiesExist } from "../properties/access";
import { AnnouncementSchema, toAnnouncement } from "./schemas";

const withAuthor = [{ model: User, as: "author", attributes: ["id", "name"] }];

/** Which announcements a membership may read. */
function visibleTo(membership: Membership): WhereOptions {
  switch (membership.role) {
    case "uni_admin":
      return {};
    case "property_manager":
      return { [Op.or]: [{ propertyId: null }, { propertyId: { [Op.in]: membership.propertyIds } }] };
    default:
      // Students: university-wide only for now. Milestone 3 adds the property they're booked into.
      return { propertyId: null };
  }
}

/** Admins can write any announcement; property managers only for their own properties. */
function assertCanWrite(membership: Membership, propertyId: string | null) {
  if (membership.role === "uni_admin") return;
  if (!propertyId || !membership.propertyIds.includes(propertyId)) {
    throw forbidden("Property managers can only post to their own properties.", "PROPERTY_NOT_ALLOWED");
  }
}

export const announcementRoutes = new Elysia({ prefix: "/announcements", tags: ["Announcements"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, membership, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const filters: WhereOptions[] = [visibleTo(membership)];
      if (query.propertyId !== undefined) filters.push({ propertyId: query.propertyId });
      const { rows, count } = await Announcement.findAndCountAll({
        where: { universityId: university.id, [Op.and]: filters },
        include: withAuthor,
        order: [["createdAt", "DESC"]],
        limit,
        offset,
      });
      return { data: rows.map(toAnnouncement), page: { page, pageSize, total: count } };
    },
    {
      member: "any",
      query: t.Object({ ...listQuery, propertyId: t.Optional(Uuid) }),
      response: pageOf(AnnouncementSchema),
      detail: {
        summary: "Announcements you can see, newest first",
        description: "Students see university-wide ones; managers also see their properties'; admins see all.",
      },
    },
  )

  .post(
    "",
    async ({ user, university, membership, meta, body, set }) => {
      const propertyId = body.propertyId ?? null;
      assertCanWrite(membership, propertyId);
      if (propertyId) await assertPropertiesExist(university.id, [propertyId], "propertyId");
      const announcement = await sequelize.transaction(async (transaction) => {
        const a = await Announcement.create(
          { universityId: university.id, propertyId, title: body.title.trim(), body: body.body.trim(), authorId: user.id },
          { transaction },
        );
        await audit(
          { user, university, meta },
          { action: "announcement.created", entityType: "announcement", entityId: a.id, changes: { title: a.title, propertyId } },
          transaction,
        );
        return a;
      });
      announcement.author = user;
      set.status = 201;
      return { data: toAnnouncement(announcement) };
    },
    {
      member: STAFF,
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        body: t.String({ minLength: 1, maxLength: 10_000 }),
        /** Leave out or null for every student. Property managers must give one of their properties. */
        propertyId: t.Optional(t.Nullable(Uuid)),
      }),
      response: { 201: dataOf(AnnouncementSchema) },
      detail: { summary: "Post an announcement" },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, membership, meta, params, body }) => {
      const announcement = await Announcement.findOne({
        where: { id: params.id, universityId: university.id },
        include: withAuthor,
      });
      if (!announcement) throw notFound("This announcement");
      assertCanWrite(membership, announcement.propertyId);

      const changes: { title?: string; body?: string } = {};
      if (body.title !== undefined) changes.title = body.title.trim();
      if (body.body !== undefined) changes.body = body.body.trim();
      const changed = diff(announcement.get(), changes, ["title", "body"]);
      if (Object.keys(changed).length) {
        await sequelize.transaction(async (transaction) => {
          await announcement.update(changes, { transaction });
          await audit(
            { user, university, meta },
            { action: "announcement.updated", entityType: "announcement", entityId: announcement.id, changes: changed },
            transaction,
          );
        });
      }
      return { data: toAnnouncement(announcement) };
    },
    {
      member: STAFF,
      params: IdParams,
      body: t.Object({
        title: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
        body: t.Optional(t.String({ minLength: 1, maxLength: 10_000 })),
      }),
      response: dataOf(AnnouncementSchema),
      detail: { summary: "Edit an announcement" },
    },
  )

  .delete(
    "/:id",
    async ({ user, university, membership, meta, params }) => {
      const announcement = await Announcement.findOne({ where: { id: params.id, universityId: university.id } });
      if (!announcement) throw notFound("This announcement");
      assertCanWrite(membership, announcement.propertyId);
      await sequelize.transaction(async (transaction) => {
        await announcement.destroy({ transaction });
        await audit(
          { user, university, meta },
          { action: "announcement.deleted", entityType: "announcement", entityId: announcement.id, changes: { title: announcement.title } },
          transaction,
        );
      });
      return ok;
    },
    {
      member: STAFF,
      params: IdParams,
      response: Ok,
      detail: { summary: "Delete an announcement" },
    },
  );
