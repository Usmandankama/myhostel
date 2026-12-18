import { Elysia, t } from "elysia";
import { Op, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { notFound } from "../../lib/errors";
import { IdParams, Sen, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { RoomType } from "../../models";
import { mediaByOwner, roomCounts, uniqueField } from "./access";
import { Amenities, BillingPeriodSchema, RoomTypeSchema, cleanAmenities, toRoomType } from "./schemas";

const NAME_TAKEN = "Another room type in this university already has this name.";

const editable = {
  name: t.String({ minLength: 1, maxLength: 100 }),
  /** Beds in the room. */
  capacity: t.Integer({ minimum: 1, maximum: 20 }),
  /** Price per billing period, in sen. Rooms can override it. */
  basePriceSen: Sen,
  billingPeriod: BillingPeriodSchema,
  amenities: Amenities,
  description: t.String({ maxLength: 5000 }),
};

type Editable = { [K in keyof typeof editable]?: (typeof editable)[K]["static"] };

function valuesFrom(body: Editable) {
  const v: Partial<RoomType> = {};
  if (body.name !== undefined) v.name = body.name.trim();
  if (body.capacity !== undefined) v.capacity = body.capacity;
  if (body.basePriceSen !== undefined) v.basePriceSen = body.basePriceSen;
  if (body.billingPeriod !== undefined) v.billingPeriod = body.billingPeriod;
  if (body.amenities !== undefined) v.amenities = cleanAmenities(body.amenities);
  if (body.description !== undefined) v.description = body.description.trim();
  return v;
}

async function withExtras(roomTypes: RoomType[]) {
  const ids = roomTypes.map((rt) => rt.id);
  const [counts, media] = await Promise.all([roomCounts("roomTypeId", ids), mediaByOwner("room_type", ids)]);
  return roomTypes.map((rt) => toRoomType(rt, counts.get(rt.id) ?? 0, media.get(rt.id)));
}

async function findRoomType(universityId: string, id: string) {
  const roomType = await RoomType.findOne({ where: { id, universityId } });
  if (!roomType) throw notFound("This room type");
  return roomType;
}

export const roomTypeRoutes = new Elysia({ prefix: "/room-types", tags: ["Rooms"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const where: WhereOptions = { universityId: university.id };
      if (query.q) Object.assign(where, { name: { [Op.iLike]: likePattern(query.q) } });
      if (query.billingPeriod) Object.assign(where, { billingPeriod: query.billingPeriod });
      const { rows, count } = await RoomType.findAndCountAll({
        where,
        order: parseSort(query.sort, { name: "name", basePriceSen: "basePriceSen", createdAt: "createdAt" }, [["name", "ASC"]]),
        limit,
        offset,
      });
      return { data: await withExtras(rows), page: { page, pageSize, total: count } };
    },
    {
      member: "any",
      query: t.Object({ ...listQuery, ...searchQuery, billingPeriod: t.Optional(BillingPeriodSchema) }),
      response: pageOf(RoomTypeSchema),
      detail: { summary: "List room types", description: "`q` searches the name. Sort by `name`, `basePriceSen` or `createdAt`." },
    },
  )

  .get(
    "/:id",
    async ({ university, params }) => {
      const [roomType] = await withExtras([await findRoomType(university.id, params.id)]);
      return { data: roomType! };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(RoomTypeSchema),
      detail: { summary: "One room type with its media" },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const values = valuesFrom(body);
      const roomType = await sequelize.transaction(async (transaction) => {
        const rt = await uniqueField("name", NAME_TAKEN, () =>
          RoomType.create(
            {
              ...values,
              universityId: university.id,
              name: values.name!,
              capacity: values.capacity!,
              basePriceSen: values.basePriceSen!,
              billingPeriod: values.billingPeriod!,
            },
            { transaction },
          ),
        );
        await audit(
          { user, university, meta },
          {
            action: "room_type.created",
            entityType: "room_type",
            entityId: rt.id,
            changes: { name: rt.name, capacity: rt.capacity, basePriceSen: rt.basePriceSen, billingPeriod: rt.billingPeriod },
          },
          transaction,
        );
        return rt;
      });
      set.status = 201;
      return { data: toRoomType(roomType) };
    },
    {
      member: ADMIN,
      body: t.Object({
        ...editable,
        amenities: t.Optional(editable.amenities),
        description: t.Optional(editable.description),
      }),
      response: { 201: dataOf(RoomTypeSchema) },
      detail: { summary: "Create a room type" },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const values = valuesFrom(body);
      const roomType = await sequelize.transaction(async (transaction) => {
        const rt = await RoomType.findOne({ where: { id: params.id, universityId: university.id }, transaction });
        if (!rt) throw notFound("This room type");
        const changes = diff(rt.get(), values);
        if (Object.keys(changes).length) {
          await uniqueField("name", NAME_TAKEN, () => rt.update(values, { transaction }));
          await audit(
            { user, university, meta },
            {
              action: changes.basePriceSen ? "room_type.price_change" : "room_type.updated",
              entityType: "room_type",
              entityId: rt.id,
              changes,
            },
            transaction,
          );
        }
        return rt;
      });
      const [result] = await withExtras([roomType]);
      return { data: result! };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Partial(t.Object(editable)),
      response: dataOf(RoomTypeSchema),
      detail: {
        summary: "Edit a room type",
        description: "A new base price applies to rooms without their own price; existing bookings keep theirs.",
      },
    },
  );
