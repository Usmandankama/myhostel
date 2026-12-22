import type { api } from "./api";

type Res<F extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;

/** A residence list from the staff route or the public one. */
export type PropertyList = Res<typeof api.v1.properties.get> | Res<typeof api.v1.public.properties.get>;
export type ListedProperty = NonNullable<PropertyList["data"]>["data"][number];

/** One residence from the staff route or the public one. */
type StaffDetail = Res<ReturnType<typeof api.v1.properties>["get"]>;
type PublicDetail = Res<ReturnType<typeof api.v1.public.properties>["get"]>;
export type PropertyDetail = StaffDetail | PublicDetail;

/** Room types from the staff route or the public one. */
export type RoomTypeList = Res<typeof api.v1["room-types"]["get"]> | Res<typeof api.v1.public["room-types"]["get"]>;
export type ListedRoomType = NonNullable<RoomTypeList["data"]>["data"][number];
