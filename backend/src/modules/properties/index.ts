import { Elysia } from "elysia";
import { blockRoutes } from "./blocks.routes";
import { headLeaseRoutes } from "./head-leases.routes";
import { mediaRoutes } from "./media.routes";
import { propertyRoutes } from "./properties.routes";
import { publicRoutes } from "./public.routes";
import { roomTypeRoutes } from "./room-types.routes";
import { roomRoutes } from "./rooms.routes";

/** Properties and rooms routes under /v1 (milestone 2). */
export const propertiesV1 = new Elysia()
  .use(publicRoutes)
  .use(propertyRoutes)
  .use(blockRoutes)
  .use(headLeaseRoutes)
  .use(roomTypeRoutes)
  .use(roomRoutes)
  .use(mediaRoutes);
