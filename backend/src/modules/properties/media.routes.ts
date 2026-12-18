import { Elysia, t } from "elysia";
import type { Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest, notFound } from "../../lib/errors";
import { IdParams, Ok, Uuid, dataOf, errorResponses, ok } from "../../lib/http";
import { storage } from "../../lib/storage";
import { claimUpload, isImage, isVideo } from "../../lib/uploads";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Media, Property, Room, RoomType, type MediaOwnerType } from "../../models";
import { MediaKindSchema, MediaOwnerTypeSchema, MediaSchema, toMedia } from "./schemas";

const owners = { property: Property, room_type: RoomType, room: Room } as const;

async function assertOwnerExists(universityId: string, ownerType: MediaOwnerType, ownerId: string, transaction: Transaction) {
  const model = owners[ownerType] as typeof Property;
  if (!(await model.count({ where: { id: ownerId, universityId }, transaction }))) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
      ownerId: `No such ${ownerType.replace("_", " ")} in this university.`,
    });
  }
}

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
        const media = await Media.findOne({ where: { id: params.id, universityId: university.id }, transaction });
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

  .delete(
    "/:id",
    async ({ user, university, meta, params }) => {
      const key = await sequelize.transaction(async (transaction) => {
        const media = await Media.findOne({ where: { id: params.id, universityId: university.id }, transaction });
        if (!media) throw notFound("This photo or video");
        await media.destroy({ transaction });
        await audit(
          { user, university, meta },
          { action: "media.deleted", entityType: "media", entityId: media.id, changes: { ownerType: media.ownerType, ownerId: media.ownerId } },
          transaction,
        );
        const stillUsed = await Media.count({ where: { storageKey: media.storageKey }, transaction });
        return stillUsed ? null : media.storageKey;
      });
      // The row is gone either way; a file left behind only costs storage
      if (key) await storage.remove(key).catch((err) => console.error(`[media] couldn't delete ${key}:`, err));
      return ok;
    },
    {
      member: ADMIN,
      params: IdParams,
      response: Ok,
      detail: { summary: "Remove a photo or video", description: "The file is deleted from storage too." },
    },
  );
