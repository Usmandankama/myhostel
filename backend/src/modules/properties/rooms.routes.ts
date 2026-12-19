import { Elysia, t } from "elysia";
import { Op, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest, forbidden, notFound } from "../../lib/errors";
import { IdParams, Sen, Uuid, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { ADMIN, STAFF, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Block, Property, Room, RoomType, type Membership } from "../../models";
import { assertManages, mediaByOwner, roomInclude, uniqueField } from "./access";
import { RoomDetailSchema, RoomSchema, RoomStatusSchema, toMedia, toRoom } from "./schemas";

const NUMBER_TAKEN = "Another room in this block already has this number.";

const editable = {
  blockId: Uuid,
  roomTypeId: Uuid,
  number: t.String({ minLength: 1, maxLength: 20 }),
  floor: t.Integer({ minimum: -5, maximum: 200 }),
  status: RoomStatusSchema,
  /** Null: charge the room type's base price. */
  priceOverrideSen: t.Nullable(Sen),
};

async function findRoom(universityId: string, id: string, transaction?: Transaction) {
  const room = await Room.findOne({ where: { id, universityId }, include: roomInclude, transaction });
  if (!room) throw notFound("This room");
  return room;
}

/** Checks a block and room type belong to the university. */
async function checkRefs(universityId: string, refs: { blockId?: string; roomTypeId?: string }, transaction: Transaction) {
  const fields: Record<string, string> = {};
  if (refs.blockId && !(await Block.count({ where: { id: refs.blockId, universityId }, transaction }))) {
    fields.blockId = "No such block in this university.";
  }
  if (refs.roomTypeId && !(await RoomType.count({ where: { id: refs.roomTypeId, universityId }, transaction }))) {
    fields.roomTypeId = "No such room type in this university.";
  }
  if (Object.keys(fields).length) throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", fields);
}

/** Property managers only see rooms in their properties. */
const scopeFor = (membership: Membership): WhereOptions =>
  membership.role === "uni_admin" ? {} : { "$block.property_id$": { [Op.in]: membership.propertyIds } };

export const roomRoutes = new Elysia({ prefix: "/rooms", tags: ["Rooms"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, membership, query }) => {
      if (query.propertyId) assertManages(membership, query.propertyId);
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }, scopeFor(membership)];
      if (query.propertyId) and.push({ "$block.property_id$": query.propertyId });
      if (query.blockId) and.push({ blockId: query.blockId });
      if (query.roomTypeId) and.push({ roomTypeId: query.roomTypeId });
      if (query.status) and.push({ status: query.status });
      if (query.floor !== undefined) and.push({ floor: query.floor });
      if (query.q) and.push({ number: { [Op.iLike]: likePattern(query.q) } });

      const { rows, count } = await Room.findAndCountAll({
        where: { [Op.and]: and },
        include: roomInclude,
        order: parseSort(
          query.sort,
          { number: "number", floor: "floor", status: "status", createdAt: "createdAt" },
          [
            [{ model: Block, as: "block" }, { model: Property, as: "property" }, "name", "ASC"],
            [{ model: Block, as: "block" }, "name", "ASC"],
            ["floor", "ASC"],
            ["number", "ASC"],
          ],
        ),
        limit,
        offset,
        subQuery: false,
      });
      return { data: rows.map(toRoom), page: { page, pageSize, total: count } };
    },
    {
      member: STAFF,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        propertyId: t.Optional(Uuid),
        blockId: t.Optional(Uuid),
        roomTypeId: t.Optional(Uuid),
        status: t.Optional(RoomStatusSchema),
        floor: t.Optional(t.Numeric()),
      }),
      response: pageOf(RoomSchema),
      detail: {
        summary: "List rooms",
        description:
          "Property managers see their properties' rooms only (403 PROPERTY_NOT_ALLOWED for another `propertyId`). " +
          "`q` searches the room number. Sort by `number`, `floor`, `status` or `createdAt`; by default by property, block, floor and number.",
      },
    },
  )

  .get(
    "/:id",
    async ({ university, membership, params }) => {
      const room = await findRoom(university.id, params.id);
      assertManages(membership, room.block!.propertyId);
      const media = await mediaByOwner("room", [room.id]);
      return { data: { ...toRoom(room), media: (media.get(room.id) ?? []).map(toMedia) } };
    },
    {
      member: STAFF,
      params: IdParams,
      response: dataOf(RoomDetailSchema),
      detail: { summary: "One room with its media" },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const room = await sequelize.transaction(async (transaction) => {
        await checkRefs(university.id, body, transaction);
        const room = await uniqueField("number", NUMBER_TAKEN, () =>
          Room.create(
            {
              universityId: university.id,
              blockId: body.blockId,
              roomTypeId: body.roomTypeId,
              number: body.number.trim(),
              floor: body.floor ?? 0,
              status: body.status ?? "available",
              priceOverrideSen: body.priceOverrideSen ?? null,
            },
            { transaction },
          ),
        );
        await audit(
          { user, university, meta },
          {
            action: "room.created",
            entityType: "room",
            entityId: room.id,
            changes: { blockId: room.blockId, roomTypeId: room.roomTypeId, number: room.number, priceOverrideSen: room.priceOverrideSen },
          },
          transaction,
        );
        return findRoom(university.id, room.id, transaction);
      });
      set.status = 201;
      return { data: toRoom(room) };
    },
    {
      member: ADMIN,
      body: t.Object({
        blockId: editable.blockId,
        roomTypeId: editable.roomTypeId,
        number: editable.number,
        floor: t.Optional(editable.floor),
        status: t.Optional(editable.status),
        priceOverrideSen: t.Optional(editable.priceOverrideSen),
      }),
      response: { 201: dataOf(RoomSchema) },
      detail: { summary: "Create a room", description: "Room numbers are unique within a block." },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, membership, meta, params, body }) => {
      const isAdmin = membership.role === "uni_admin";
      if (!isAdmin && Object.keys(body).some((field) => field !== "status")) {
        throw forbidden("Property managers can only change a room's status.", "STATUS_ONLY");
      }

      const room = await sequelize.transaction(async (transaction) => {
        const room = await findRoom(university.id, params.id, transaction);
        assertManages(membership, room.block!.propertyId);

        const values: Partial<Room> = {};
        if (body.blockId !== undefined) values.blockId = body.blockId;
        if (body.roomTypeId !== undefined) values.roomTypeId = body.roomTypeId;
        if (body.number !== undefined) values.number = body.number.trim();
        if (body.floor !== undefined) values.floor = body.floor;
        if (body.status !== undefined) values.status = body.status;
        if (body.priceOverrideSen !== undefined) values.priceOverrideSen = body.priceOverrideSen;

        const changes = diff(room.get(), values);
        if (!Object.keys(changes).length) return room;

        await checkRefs(
          university.id,
          { blockId: changes.blockId ? values.blockId : undefined, roomTypeId: changes.roomTypeId ? values.roomTypeId : undefined },
          transaction,
        );
        await uniqueField("number", NUMBER_TAKEN, () => room.update(values, { transaction }));

        // One entry per kind of change, so price and status history are easy to find
        const { status, priceOverrideSen, ...rest } = changes;
        const entries: [string, Record<string, unknown>][] = [];
        if (status) entries.push(["room.status_change", { status }]);
        if (priceOverrideSen) entries.push(["room.price_change", { priceOverrideSen }]);
        if (Object.keys(rest).length) entries.push(["room.updated", rest]);
        for (const [action, entryChanges] of entries) {
          await audit({ user, university, meta }, { action, entityType: "room", entityId: room.id, changes: entryChanges }, transaction);
        }
        return findRoom(university.id, room.id, transaction);
      });
      return { data: toRoom(room) };
    },
    {
      member: STAFF,
      params: IdParams,
      body: t.Partial(t.Object(editable)),
      response: dataOf(RoomSchema),
      detail: {
        summary: "Edit a room, or change its status",
        description:
          "Admins can change anything; property managers only `status`, and only in their properties (403 STATUS_ONLY otherwise).",
      },
    },
  );
