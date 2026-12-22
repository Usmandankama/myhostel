import { Elysia, t } from "elysia";
import { Op, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest, notFound } from "../../lib/errors";
import { IdParams, Ok, Uuid, dataOf, errorResponses, ok } from "../../lib/http";
import { storage } from "../../lib/storage";
import { claimUpload, isImage, isVideo } from "../../lib/uploads";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Media, MediaLink, Property, Room, RoomType, type MediaOwnerType } from "../../models";
import { MediaKindSchema, MediaOwnerTypeSchema, MediaSchema, TourLinkSchema, toMedia } from "./schemas";

const owners = { property: Property, room_type: RoomType, room: Room } as const;

async function assertOwnerExists(universityId: string, ownerType: MediaOwnerType, ownerId: string, transaction: Transaction) {
  const model = owners[ownerType] as typeof Property;
  if (!(await model.count({ where: { id: ownerId, universityId }, transaction }))) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
      ownerId: `No such ${ownerType.replace("_", " ")} in this university.`,
    });
  }
}

const withLinks = [{ model: MediaLink, as: "links" }];

const Caption = t.String({ maxLength: 300 });
const SortOrder = t.Integer({ minimum: 0, maximum: 10_000 });

export const mediaRoutes = new Elysia({ prefix: "/media", tags: ["Media"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const media = await sequelize.transaction(async (transaction) => {
        await assertOwnerExists(university.id, body.ownerType, body.ownerId, transaction);
        const upload = await claimUpload(body.key, { universityId: university.id, purpose: "media", field: "key" }, transaction);
        const fits = body.kind === "video" ? isVideo(upload.contentType) : isImage(upload.contentType);
        if (!fits) {
          throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
            kind: body.kind === "video" ? "This file isn't a video." : "This file isn't an image.",
          });
        }
        if (body.smallKey) {
          if (body.kind !== "panorama") {
            throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { smallKey: "Only panoramas have a smaller copy." });
          }
          const small = await claimUpload(body.smallKey, { universityId: university.id, purpose: "media", field: "smallKey" }, transaction);
          if (!isImage(small.contentType)) {
            throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { smallKey: "This file isn't an image." });
          }
        }
        // New media go last unless a position is given
        const last = (await Media.max<number, Media>("sortOrder", {
          where: { ownerType: body.ownerType, ownerId: body.ownerId },
          transaction,
        })) as number | null;
        const media = await Media.create(
          {
            universityId: university.id,
            ownerType: body.ownerType,
            ownerId: body.ownerId,
            kind: body.kind,
            storageKey: body.key,
            smallStorageKey: body.smallKey ?? null,
            caption: body.caption?.trim() ?? "",
            sortOrder: body.sortOrder ?? (last === null ? 0 : last + 1),
          },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "media.created",
            entityType: "media",
            entityId: media.id,
            changes: { ownerType: media.ownerType, ownerId: media.ownerId, kind: media.kind },
          },
          transaction,
        );
        return media;
      });
      set.status = 201;
      return { data: toMedia(media) };
    },
    {
      member: ADMIN,
      body: t.Object({
        ownerType: MediaOwnerTypeSchema,
        ownerId: Uuid,
        /** `video` needs a video file; `photo` and `panorama` need an image. */
        kind: MediaKindSchema,
        /** `key` from POST /v1/uploads with purpose `media`. */
        key: t.String({ minLength: 1, maxLength: 300 }),
        /** For large panoramas: `key` of a smaller copy, uploaded the same way, that phones load instead. */
        smallKey: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        caption: t.Optional(Caption),
        /** Lowest first; the first photo is the property's cover. Defaults to last. */
        sortOrder: t.Optional(SortOrder),
      }),
      response: { 201: dataOf(MediaSchema) },
      detail: { summary: "Attach an uploaded photo, video or panorama to a property, room type or room" },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const media = await sequelize.transaction(async (transaction) => {
        const media = await Media.findOne({ where: { id: params.id, universityId: university.id }, include: withLinks, transaction });
        if (!media) throw notFound("This photo or video");
        const values: Partial<Media> = {};
        if (body.caption !== undefined) values.caption = body.caption.trim();
        if (body.sortOrder !== undefined) values.sortOrder = body.sortOrder;
        const changes = diff(media.get(), values, ["caption", "sortOrder"]);
        if (Object.keys(changes).length) {
          await media.update(values, { transaction });
          await audit({ user, university, meta }, { action: "media.updated", entityType: "media", entityId: media.id, changes }, transaction);
        }
        return media;
      });
      return { data: toMedia(media) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ caption: t.Optional(Caption), sortOrder: t.Optional(SortOrder) }),
      response: dataOf(MediaSchema),
      detail: { summary: "Change a caption or position" },
    },
  )

  .put(
    "/:id/links",
    async ({ user, university, meta, params, body }) => {
      const media = await sequelize.transaction(async (transaction) => {
        // Locked, so two people saving at once can't mix their arrows
        const media = await Media.findOne({ where: { id: params.id, universityId: university.id }, transaction, lock: transaction.LOCK.UPDATE });
        if (!media) throw notFound("This panorama");
        if (media.kind !== "panorama") throw badRequest("NOT_A_PANORAMA", "Only 360° photos can have arrows.");

        const targets = [...new Set(body.links.map((l) => l.toId))];
        const invalid = (message: string) => badRequest("VALIDATION_FAILED", "Check the highlighted fields.", { links: message });
        if (targets.length !== body.links.length) throw invalid("Use one arrow for each place it leads to.");
        if (targets.includes(media.id)) throw invalid("An arrow can't lead back to the same panorama.");
        const found = await Media.count({
          where: { id: { [Op.in]: targets }, universityId: university.id, ownerType: media.ownerType, ownerId: media.ownerId, kind: "panorama" },
          transaction,
        });
        if (found !== targets.length) throw invalid("Arrows can only lead to other panoramas of the same place.");

        await MediaLink.destroy({ where: { fromMediaId: media.id }, transaction });
        media.links = await MediaLink.bulkCreate(
          body.links.map((l) => ({ fromMediaId: media.id, toMediaId: l.toId, yaw: l.yaw, pitch: l.pitch })),
          { transaction },
        );
        await audit(
          { user, university, meta },
          { action: "media.links_updated", entityType: "media", entityId: media.id, changes: { links: body.links.length } },
          transaction,
        );
        return media;
      });
      return { data: toMedia(media) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ links: t.Array(TourLinkSchema, { maxItems: 20 }) }),
      response: dataOf(MediaSchema),
      detail: {
        summary: "Set a panorama's arrows",
        description:
          "Replaces all arrows of this panorama. Each leads to another panorama of the same property, room type or room; send an empty list to remove them. 400 `NOT_A_PANORAMA` for photos and videos.",
      },
    },
  )

  .delete(
    "/:id",
    async ({ user, university, meta, params }) => {
      const keys = await sequelize.transaction(async (transaction) => {
        const media = await Media.findOne({ where: { id: params.id, universityId: university.id }, transaction });
        if (!media) throw notFound("This photo or video");
        await media.destroy({ transaction });
        await audit(
          { user, university, meta },
          { action: "media.deleted", entityType: "media", entityId: media.id, changes: { ownerType: media.ownerType, ownerId: media.ownerId } },
          transaction,
        );
        const unused: string[] = [];
        for (const key of [media.storageKey, media.smallStorageKey]) {
          if (!key) continue;
          const stillUsed = await Media.count({ where: { [Op.or]: [{ storageKey: key }, { smallStorageKey: key }] }, transaction });
          if (!stillUsed) unused.push(key);
        }
        return unused;
      });
      // The row is gone either way; a file left behind only costs storage
      for (const key of keys) {
        await storage.remove(key).catch((err) => console.error(`[media] couldn't delete ${key}:`, err));
      }
      return ok;
    },
    {
      member: ADMIN,
      params: IdParams,
      response: Ok,
      detail: { summary: "Remove a photo or video", description: "The file is deleted from storage too." },
    },
  );
