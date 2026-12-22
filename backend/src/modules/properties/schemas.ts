import { t, type Static } from "elysia";
import { DateOnly, DateTime, Uuid, iso, oneOf } from "../../lib/http";
import { fileUrl } from "../../lib/storage";
import {
  BILLING_PERIODS,
  GENDER_RESTRICTIONS,
  MEDIA_KINDS,
  MEDIA_OWNER_TYPES,
  NEARBY_KINDS,
  OWNERSHIP_TYPES,
  PROPERTY_STATUSES,
  ROOM_STATUSES,
  type Block,
  type HeadLease,
  type Media,
  type Property,
  type Room,
  type RoomType,
} from "../../models";

// Response shapes for the Properties and rooms milestone, and the functions that build them.
// Stored files come back as short-lived `…Url` fields; money is whole sen.

export const PropertyStatusSchema = oneOf(PROPERTY_STATUSES);
export const OwnershipTypeSchema = oneOf(OWNERSHIP_TYPES);
export const GenderRestrictionSchema = oneOf(GENDER_RESTRICTIONS);
export const BillingPeriodSchema = oneOf(BILLING_PERIODS);
export const RoomStatusSchema = oneOf(ROOM_STATUSES);
export const MediaOwnerTypeSchema = oneOf(MEDIA_OWNER_TYPES);
export const MediaKindSchema = oneOf(MEDIA_KINDS);

/** Up to 50 short labels such as "Wi-Fi" or "Laundry". */
export const Amenities = t.Array(t.String({ minLength: 1, maxLength: 60 }), { maxItems: 50 });
export const cleanAmenities = (list: string[]) => [...new Set(list.map((a) => a.trim()).filter(Boolean))];

// ---------- Media ----------

/** An arrow in a panorama that leads to another one. */
export const TourLinkSchema = t.Object({
  /** The panorama it leads to. */
  toId: Uuid,
  /** Degrees from the panorama's centre, positive to the right. */
  yaw: t.Number({ minimum: -180, maximum: 180 }),
  /** Degrees from the horizon, positive upwards. */
  pitch: t.Number({ minimum: -90, maximum: 90 }),
});

export const MediaSchema = t.Object({
  id: Uuid,
  ownerType: MediaOwnerTypeSchema,
  ownerId: Uuid,
  kind: MediaKindSchema,
  /** Short-lived link to the file. */
  url: t.String(),
  /** A smaller copy of a large panorama, for phones; null when there's none. */
  smallUrl: t.Nullable(t.String()),
  caption: t.String(),
  sortOrder: t.Integer(),
  /** Arrows to other panoramas; always empty for photos and videos. */
  links: t.Array(TourLinkSchema),
  createdAt: DateTime,
});

/** Needs `links` loaded. */
export const toMedia = (m: Media): Static<typeof MediaSchema> => ({
  id: m.id,
  ownerType: m.ownerType,
  ownerId: m.ownerId,
  kind: m.kind,
  url: fileUrl(m.storageKey)!,
  smallUrl: fileUrl(m.smallStorageKey),
  caption: m.caption,
  sortOrder: m.sortOrder,
  links: (m.links ?? []).map((l) => ({ toId: l.toMediaId, yaw: l.yaw, pitch: l.pitch })),
  createdAt: iso(m.createdAt),
});

// ---------- Properties ----------

const PersonRef = t.Object({ id: Uuid, name: t.String() });

export const PropertySchema = t.Object({
  id: Uuid,
  name: t.String(),
  campus: t.Nullable(t.String()),
  address: t.String(),
  lat: t.Nullable(t.Number()),
  lng: t.Nullable(t.Number()),
  ownershipType: OwnershipTypeSchema,
  amenities: t.Array(t.String()),
  description: t.String(),
  status: PropertyStatusSchema,
  /** The staff member in charge. */
  manager: t.Nullable(PersonRef),
  /** The first photo, if any. */
  coverPhotoUrl: t.Nullable(t.String()),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toProperty = (p: Property, media: Media[] = []): Static<typeof PropertySchema> => ({
  id: p.id,
  name: p.name,
  campus: p.campus ?? null,
  address: p.address,
  lat: p.lat ?? null,
  lng: p.lng ?? null,
  ownershipType: p.ownershipType,
  amenities: p.amenities,
  description: p.description,
  status: p.status,
  manager: p.manager ? { id: p.manager.id, name: p.manager.name } : null,
  coverPhotoUrl: fileUrl(media.find((m) => m.kind === "photo")?.storageKey),
  createdAt: iso(p.createdAt),
  updatedAt: iso(p.updatedAt),
});

// ---------- Nearby places ----------

export const NearbyPlaceSchema = t.Object({
  kind: oneOf(NEARBY_KINDS),
  name: t.String(),
  lat: t.Number(),
  lng: t.Number(),
  /** In a straight line, not by road. */
  distanceM: t.Integer(),
});

/** Only on a single property, not in lists. */
export const NearbyFields = t.Object({
  /** Stations, bus stops, universities and groceries, nearest first. From OpenStreetMap. */
  nearby: t.Array(NearbyPlaceSchema),
  /** When staff last looked them up; null if never for these coordinates. */
  nearbyUpdatedAt: t.Nullable(DateTime),
});

export const toNearby = (p: Property): Static<typeof NearbyFields> => ({
  nearby: p.nearby,
  nearbyUpdatedAt: p.nearbyUpdatedAt ? iso(p.nearbyUpdatedAt) : null,
});

// ---------- Blocks ----------

export const BlockSchema = t.Object({
  id: Uuid,
  propertyId: Uuid,
  name: t.String(),
  genderRestriction: GenderRestrictionSchema,
  roomCount: t.Integer(),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toBlock = (b: Block, roomCount = 0): Static<typeof BlockSchema> => ({
  id: b.id,
  propertyId: b.propertyId,
  name: b.name,
  genderRestriction: b.genderRestriction,
  roomCount,
  createdAt: iso(b.createdAt),
  updatedAt: iso(b.updatedAt),
});

/** A room type offered at one property, with its price range there. Blocked rooms are left out. */
export const OfferedRoomTypeSchema = t.Object({
  id: Uuid,
  name: t.String(),
  capacity: t.Integer(),
  billingPeriod: BillingPeriodSchema,
  priceFromSen: t.Integer(),
  priceToSen: t.Integer(),
  rooms: t.Integer(),
  availableRooms: t.Integer(),
  /** 360° photos of a room of this type, joined by their `links`. */
  panoramas: t.Array(MediaSchema),
});

export const PropertyDetailSchema = t.Composite([
  PropertySchema,
  NearbyFields,
  t.Object({
    blocks: t.Array(BlockSchema),
    /** Room types with rooms in this property, for listings and application preferences. */
    roomTypes: t.Array(OfferedRoomTypeSchema),
    media: t.Array(MediaSchema),
  }),
]);

// ---------- Room types ----------

export const RoomTypeSchema = t.Object({
  id: Uuid,
  name: t.String(),
  capacity: t.Integer(),
  basePriceSen: t.Integer(),
  billingPeriod: BillingPeriodSchema,
  amenities: t.Array(t.String()),
  description: t.String(),
  roomCount: t.Integer(),
  media: t.Array(MediaSchema),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toRoomType = (rt: RoomType, roomCount = 0, media: Media[] = []): Static<typeof RoomTypeSchema> => ({
  id: rt.id,
  name: rt.name,
  capacity: rt.capacity,
  basePriceSen: rt.basePriceSen,
  billingPeriod: rt.billingPeriod,
  amenities: rt.amenities,
  description: rt.description,
  roomCount,
  media: media.map(toMedia),
  createdAt: iso(rt.createdAt),
  updatedAt: iso(rt.updatedAt),
});

// ---------- Rooms ----------

export const RoomSchema = t.Object({
  id: Uuid,
  number: t.String(),
  floor: t.Integer(),
  status: RoomStatusSchema,
  /** Null: the room type's base price applies. */
  priceOverrideSen: t.Nullable(t.Integer()),
  /** What the room costs per billing period: the override, or else the room type's base price. */
  priceSen: t.Integer(),
  property: t.Object({ id: Uuid, name: t.String() }),
  block: t.Object({ id: Uuid, name: t.String(), genderRestriction: GenderRestrictionSchema }),
  roomType: t.Object({ id: Uuid, name: t.String(), capacity: t.Integer(), billingPeriod: BillingPeriodSchema }),
  createdAt: DateTime,
  updatedAt: DateTime,
});

/** Needs `block.property` and `roomType` loaded. */
export const toRoom = (r: Room): Static<typeof RoomSchema> => {
  const block = r.block!;
  const property = block.property!;
  const rt = r.roomType!;
  return {
    id: r.id,
    number: r.number,
    floor: r.floor,
    status: r.status,
    priceOverrideSen: r.priceOverrideSen ?? null,
    priceSen: r.priceOverrideSen ?? rt.basePriceSen,
    property: { id: property.id, name: property.name },
    block: { id: block.id, name: block.name, genderRestriction: block.genderRestriction },
    roomType: { id: rt.id, name: rt.name, capacity: rt.capacity, billingPeriod: rt.billingPeriod },
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
};

export const RoomDetailSchema = t.Composite([RoomSchema, t.Object({ media: t.Array(MediaSchema) })]);

// ---------- Head leases ----------

export const HeadLeaseSchema = t.Object({
  id: Uuid,
  propertyId: Uuid,
  landlordName: t.String(),
  landlordContact: t.String(),
  startDate: DateOnly,
  /** No booking may end after this. */
  endDate: DateOnly,
  monthlyRentSen: t.Integer(),
  /** Short-lived link to the scanned agreement. */
  documentUrl: t.Nullable(t.String()),
  createdAt: DateTime,
  updatedAt: DateTime,
});

export const toHeadLease = (l: HeadLease): Static<typeof HeadLeaseSchema> => ({
  id: l.id,
  propertyId: l.propertyId,
  landlordName: l.landlordName,
  landlordContact: l.landlordContact,
  startDate: l.startDate,
  endDate: l.endDate,
  monthlyRentSen: l.monthlyRentSen,
  documentUrl: fileUrl(l.documentKey),
  createdAt: iso(l.createdAt),
  updatedAt: iso(l.updatedAt),
});
