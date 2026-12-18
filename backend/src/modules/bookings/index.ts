import { Elysia } from "elysia";
import { applicationRoutes } from "./applications.routes";
import { bookingRoutes } from "./bookings.routes";
import { offerRoutes } from "./offers.routes";
import { windowRoutes } from "./windows.routes";

/** Applications and bookings routes under /v1 (milestone 3). */
export const bookingsV1 = new Elysia().use(windowRoutes).use(applicationRoutes).use(offerRoutes).use(bookingRoutes);
