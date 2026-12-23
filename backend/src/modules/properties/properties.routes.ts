import { Elysia, t } from "elysia";
import { Op, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff, type ActorContext } from "../../lib/audit";
import { badRequest, conflict } from "../../lib/errors";
import { ErrorSchema, IdParams, Uuid, dataOf, errorResponses, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Block, Property, User } from "../../models";
import {
  findManagerMembership,
  findProperty,
  mediaByOwner,
  offeredRoomTypes,
  roomCounts,
  uniqueField,
} from "./access";
import { findNearby } from "./nearby";
import {
  Amenities,
  NearbyFields,
  OwnershipTypeSchema,
  PropertyDetailSchema,
  PropertySchema,
  PropertyStatusSchema,
  cleanAmenities,
  toBlock,
  toMedia,
  toNearby,
  toProperty,
} from "./schemas";

const NAME_TAKEN = "Another property in this university already has this name.";
const withManager = [{ model: User, as: "manager", attributes: ["id", "name"] }];

const editable = {
  name: t.String({ minLength: 1, maxLength: 150 }),
  campus: t.Nullable(t.String({ maxLength: 100 })),
  address: t.String({ minLength: 1, maxLength: 500 }),
  lat: t.Nullable(t.Number({ minimum: -90, maximum: 90 })),
  lng: t.Nullable(t.Number({ minimum: -180, maximum: 180 })),
  ownershipType: OwnershipTypeSchema,
  amenities: Amenities,
  description: t.String({ maxLength: 5000 }),
  /** Inactive properties are hidden from students. */
  status: PropertyStatusSchema,
  /** A staff member of this university. A property manager named here is also given access to the property. */
  managerId: t.Nullable(Uuid),
};

type Editable = { [K in keyof typeof editable]?: (typeof editable)[K]["static"] };

function valuesFrom(body: Editable) {
  const v: Partial<Property> = {};
  if (body.name !== undefined) v.name = body.name.trim();
  if (body.campus !== undefined) v.campus = body.campus?.trim() || null;
  if (body.address !== undefined) v.address = body.address.trim();
  if (body.lat !== undefined) v.lat = body.lat;
  if (body.lng !== undefined) v.lng = body.lng;
  if (body.ownershipType !== undefined) v.ownershipType = body.ownershipType;
  if (body.amenities !== undefined) v.amenities = cleanAmenities(body.amenities);
  if (body.description !== undefined) v.description = body.description.trim();
  if (body.status !== undefined) v.status = body.status;
  if (body.managerId !== undefined) v.managerId = body.managerId;
  return v;
}

/** Gives a property manager named as a property's manager access to it, if they don't have it yet. */
async function grantManagerAccess(ctx: ActorContext, universityId: string, managerId: string, propertyId: string, transaction: Transaction) {
  const membership = await findManagerMembership(universityId, managerId, transaction);
  if (membership.role !== "property_manager" || membership.propertyIds.includes(propertyId)) return;
  const propertyIds = [...membership.propertyIds, propertyId];
  await audit(
    ctx,
    {
      action: "member.updated",
      entityType: "membership",
      entityId: membership.id,
      changes: { propertyIds: [membership.propertyIds, propertyIds] },
    },
    transaction,
  );
  await membership.update({ propertyIds }, { transaction });
}

async function detail(property: Property) {
  const [blocks, roomTypes, media] = await Promise.all([
    Block.findAll({ where: { propertyId: property.id }, order: [["name", "ASC"]] }),
    offeredRoomTypes(property.id),
    mediaByOwner("property", [property.id]),
  ]);
  const counts = await roomCounts("blockId", blocks.map((b) => b.id));
  const own = media.get(property.id) ?? [];
  return {
    ...toProperty(property, own),
    ...toNearby(property),
    blocks: blocks.map((b) => toBlock(b, counts.get(b.id) ?? 0)),
    roomTypes,
    media: own.map(toMedia),
  };
}

export const propertyRoutes = new Elysia({ prefix: "/properties", tags: ["Properties"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, membership, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const and: WhereOptions[] = [{ universityId: university.id }];
      // Students only ever see active properties
      if (membership.role === "student") and.push({ status: "active" });
      else if (query.status) and.push({ status: query.status });
      if (query.ownershipType) and.push({ ownershipType: query.ownershipType });
      if (query.campus) and.push({ campus: { [Op.iLike]: query.campus } });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({ [Op.or]: [{ name: { [Op.iLike]: like } }, { campus: { [Op.iLike]: like } }, { address: { [Op.iLike]: like } }] });
      }
      const { rows, count } = await Property.findAndCountAll({
        where: { [Op.and]: and },
        include: withManager,
        order: parseSort(query.sort, { name: "name", createdAt: "createdAt" }, [["name", "ASC"]]),
        limit,
        offset,
      });
      const media = await mediaByOwner("property", rows.map((p) => p.id));
      return { data: rows.map((p) => toProperty(p, media.get(p.id))), page: { page, pageSize, total: count } };
    },
    {
      member: "any",
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        /** Staff only; students always get active properties. */
        status: t.Optional(PropertyStatusSchema),
        ownershipType: t.Optional(OwnershipTypeSchema),
        campus: t.Optional(t.String({ maxLength: 100 })),
      }),
      response: pageOf(PropertySchema),
      detail: {
        summary: "List properties",
        description: "Students see active properties only. `q` searches name, campus and address. Sort by `name` or `createdAt`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ university, membership, params }) => {
      const property = await findProperty(university.id, params.id, membership);
      return { data: await detail(property) };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(PropertyDetailSchema),
      detail: {
        summary: "One property with its blocks, room types on offer and media",
        description: "Students get 404 for inactive properties.",
      },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const values = valuesFrom(body);
      const property = await sequelize.transaction(async (transaction) => {
        const created = await uniqueField("name", NAME_TAKEN, () =>
          Property.create(
            {
              ...values,
              universityId: university.id,
              name: values.name!,
              address: values.address!,
              ownershipType: values.ownershipType!,
            },
            { transaction },
          ),
        );
        const ctx = { user, university, meta };
        if (created.managerId) await grantManagerAccess(ctx, university.id, created.managerId, created.id, transaction);
        await audit(
          ctx,
          {
            action: "property.created",
            entityType: "property",
            entityId: created.id,
            changes: { name: created.name, ownershipType: created.ownershipType, status: created.status },
          },
          transaction,
        );
        return findProperty(university.id, created.id, undefined, transaction);
      });
      set.status = 201;
      return { data: await detail(property) };
    },
    {
      member: ADMIN,
      body: t.Object({
        name: editable.name,
        campus: t.Optional(editable.campus),
        address: editable.address,
        lat: t.Optional(editable.lat),
        lng: t.Optional(editable.lng),
        ownershipType: editable.ownershipType,
        amenities: t.Optional(editable.amenities),
        description: t.Optional(editable.description),
        status: t.Optional(editable.status),
        managerId: t.Optional(editable.managerId),
      }),
      response: { 201: dataOf(PropertyDetailSchema) },
      detail: { summary: "Create a property", description: "New properties are active unless `status` says otherwise." },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const values = valuesFrom(body);
      const property = await sequelize.transaction(async (transaction) => {
        const property = await findProperty(university.id, params.id, undefined, transaction);
        const changes = diff(property.get(), values);
        if (!Object.keys(changes).length) return property;

        const ctx = { user, university, meta };
        // Nearby places belong to the old spot once the coordinates change
        const moved = changes.lat || changes.lng ? { nearby: [], nearbyUpdatedAt: null } : {};
        await uniqueField("name", NAME_TAKEN, () => property.update({ ...values, ...moved }, { transaction }));
        if (changes.managerId && property.managerId) {
          await grantManagerAccess(ctx, university.id, property.managerId, property.id, transaction);
        }
        await audit(
          ctx,
          {
            action: changes.status ? (values.status === "inactive" ? "property.deactivated" : "property.activated") : "property.updated",
            entityType: "property",
            entityId: property.id,
            changes,
          },
          transaction,
        );
        return findProperty(university.id, property.id, undefined, transaction);
      });
      return { data: await detail(property) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Partial(t.Object(editable)),
      response: dataOf(PropertyDetailSchema),
      detail: {
        summary: "Edit a property, or make it inactive",
        description:
          "Send only the fields to change. `null` clears campus, coordinates or manager. Changing the coordinates clears the nearby places.",
      },
    },
  )

  .post(
    "/:id/nearby",
    async ({ user, university, meta, params }) => {
      const before = await findProperty(university.id, params.id);
      const { lat, lng } = before;
      if (lat === null || lng === null) throw badRequest("NO_COORDINATES", "Add the property's latitude and longitude first.");
      rateLimit(`nearby:${university.id}`, 30, 10 * 60_000);

      // Outside the transaction: this can take a while
      const nearby = await findNearby(lat, lng);
      const property = await sequelize.transaction(async (transaction) => {
        const property = await findProperty(university.id, params.id, undefined, transaction);
        if (property.lat !== lat || property.lng !== lng) {
          throw conflict("COORDINATES_CHANGED", "Someone changed the coordinates in the meantime. Try again.");
        }
        // `silent`: leave updatedAt alone, nobody edited the property itself
        await property.update({ nearby, nearbyUpdatedAt: new Date() }, { transaction, silent: true });
        await audit(
          { user, university, meta },
          { action: "property.nearby_updated", entityType: "property", entityId: property.id, changes: { places: nearby.length } },
          transaction,
        );
        return property;
      });
      return { data: toNearby(property) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: { 200: dataOf(NearbyFields), 503: ErrorSchema },
      detail: {
        summary: "Find nearby places",
        description:
          "Looks up stations, bus stops, universities and groceries around the property on OpenStreetMap and stores them, replacing the earlier ones. 503 `MAP_SERVICE_BUSY` when the map service doesn't answer; nothing changes then.",
      },
    },
  );
