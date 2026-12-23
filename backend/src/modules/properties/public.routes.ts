import { Elysia, t, type Static } from "elysia";
import { Op, literal, type WhereOptions } from "sequelize";
import { notFound } from "../../lib/errors";
import { IdParams, Uuid, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import { requestMeta } from "../../middleware/request-meta";
import { Block, Property, RoomType, University } from "../../models";
import { mediaByOwner, offeredRoomTypes, roomCounts } from "./access";
import {
  BillingPeriodSchema,
  BlockSchema,
  MediaSchema,
  NearbyFields,
  OfferedRoomTypeSchema,
  OwnershipTypeSchema,
  PropertySchema,
  toBlock,
  toMedia,
  toNearby,
  toProperty,
} from "./schemas";

// Browsing without signing in: active residences of active universities, for anyone.
// Only what a prospective student needs to choose a place. No staff names, no inactive properties,
// nothing about individual rooms or bookings. Applying still needs an account.

const UniversityRef = t.Object({ id: Uuid, slug: t.String(), name: t.String() });

export const PublicPropertySchema = t.Composite([
  t.Omit(PropertySchema, ["status", "manager", "createdAt", "updatedAt"]),
  t.Object({ university: UniversityRef }),
]);

export const PublicPropertyDetailSchema = t.Composite([
  PublicPropertySchema,
  NearbyFields,
  t.Object({
    blocks: t.Array(t.Omit(BlockSchema, ["createdAt", "updatedAt"])),
    roomTypes: t.Array(OfferedRoomTypeSchema),
    media: t.Array(MediaSchema),
  }),
]);

export const PublicRoomTypeSchema = t.Object({
  id: Uuid,
  name: t.String(),
  capacity: t.Integer(),
  basePriceSen: t.Integer(),
  billingPeriod: BillingPeriodSchema,
  /** Rooms of this type across the university. */
  roomCount: t.Integer(),
  university: UniversityRef,
});

const activeUniversity = { model: University, as: "university", required: true, where: { status: "active" } };

const universityRef = (u: University) => ({ id: u.id, slug: u.slug, name: u.name });

function toPublicProperty(p: Property, media: Parameters<typeof toProperty>[1]): Static<typeof PublicPropertySchema> {
  const { status: _s, manager: _m, createdAt: _c, updatedAt: _u, ...rest } = toProperty(p, media);
  return { ...rest, university: universityRef(p.university!) };
}

/** Generous, per IP: enough for anyone browsing, not for scraping the whole catalogue in a burst. */
function limitByIp(ip: string) {
  rateLimit(`public:${ip}`, 300, 60_000);
}

export const publicRoutes = new Elysia({ prefix: "/public", tags: ["Public"] })
  .use(requestMeta)
  .guard({ response: errorResponses, detail: { security: [] } })
  .onBeforeHandle(({ meta }) => limitByIp(meta.ip ?? "unknown"))

  .get(
    "/universities",
    async () => {
      const rows = await University.findAll({ where: { status: "active" }, order: [["name", "ASC"]] });
      return { data: rows.map(universityRef) };
    },
    {
      response: dataOf(t.Array(UniversityRef)),
      detail: { summary: "Universities", description: "Active universities, to filter residences by. No sign-in needed." },
    },
  )

  .get(
    "/properties",
    async ({ query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ status: "active" }];
      if (query.university) and.push({ universityId: query.university });
      if (query.ownershipType) and.push({ ownershipType: query.ownershipType });
      if (query.campus) and.push({ campus: { [Op.iLike]: query.campus } });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({ [Op.or]: [{ name: { [Op.iLike]: like } }, { campus: { [Op.iLike]: like } }, { address: { [Op.iLike]: like } }] });
      }
      const { rows, count } = await Property.findAndCountAll({
        where: { [Op.and]: and },
        include: [activeUniversity],
        order: parseSort(query.sort, { name: "name", createdAt: "createdAt" }, [["name", "ASC"]]),
        limit,
        offset,
      });
      const media = await mediaByOwner("property", rows.map((p) => p.id));
      return { data: rows.map((p) => toPublicProperty(p, media.get(p.id))), page: { page, pageSize, total: count } };
    },
    {
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        /** A university's id, from /v1/public/universities. All universities when left out. */
        university: t.Optional(Uuid),
        ownershipType: t.Optional(OwnershipTypeSchema),
        campus: t.Optional(t.String({ maxLength: 100 })),
      }),
      response: pageOf(PublicPropertySchema),
      detail: {
        summary: "Browse residences",
        description: "Active residences of active universities. No sign-in needed. `q` searches name, campus and address. Sort by `name` or `createdAt`.",
      },
    },
  )

  .get(
    "/properties/:id",
    async ({ params }) => {
      const property = await Property.findOne({ where: { id: params.id, status: "active" }, include: [activeUniversity] });
      if (!property) throw notFound("This residence");
      const [blocks, roomTypes, media] = await Promise.all([
        Block.findAll({ where: { propertyId: property.id }, order: [["name", "ASC"]] }),
        offeredRoomTypes(property.id),
        mediaByOwner("property", [property.id]),
      ]);
      const counts = await roomCounts("blockId", blocks.map((b) => b.id));
      const own = media.get(property.id) ?? [];
      return {
        data: {
          ...toPublicProperty(property, own),
          ...toNearby(property),
          blocks: blocks.map((b) => {
            const { createdAt: _c, updatedAt: _u, ...rest } = toBlock(b, counts.get(b.id) ?? 0);
            return rest;
          }),
          roomTypes,
          media: own.map(toMedia),
        },
      };
    },
    {
      params: IdParams,
      response: dataOf(PublicPropertyDetailSchema),
      detail: { summary: "One residence", description: "Its blocks, room types on offer and photos. No sign-in needed. 404 for inactive residences." },
    },
  )

  .get(
    "/room-types",
    async ({ query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      // Only room types with rooms in an active residence
      const offered = literal(
        `EXISTS (SELECT 1 FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN properties p ON p.id = b.property_id
                  WHERE r.room_type_id = "RoomType"."id" AND p.status = 'active' AND r.status <> 'blocked')`,
      );
      const and: WhereOptions[] = [offered as unknown as WhereOptions];
      if (query.university) and.push({ universityId: query.university });
      const { rows, count } = await RoomType.findAndCountAll({
        where: { [Op.and]: and },
        include: [activeUniversity],
        order: parseSort(query.sort, { name: "name", basePriceSen: "basePriceSen" }, [["name", "ASC"]]),
        limit,
        offset,
      });
      const counts = await roomCounts("roomTypeId", rows.map((rt) => rt.id));
      return {
        data: rows.map((rt) => ({
          id: rt.id,
          name: rt.name,
          capacity: rt.capacity,
          basePriceSen: rt.basePriceSen,
          billingPeriod: rt.billingPeriod,
          roomCount: counts.get(rt.id) ?? 0,
          university: universityRef(rt.university!),
        })),
        page: { page, pageSize, total: count },
      };
    },
    {
      query: t.Object({ ...listQuery, university: t.Optional(Uuid) }),
      response: pageOf(PublicRoomTypeSchema),
      detail: {
        summary: "Room types on offer",
        description: "Room types with rooms in an active residence. No sign-in needed. Sort by `name` or `basePriceSen`.",
      },
    },
  );
