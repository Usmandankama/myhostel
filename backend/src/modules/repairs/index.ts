import { Elysia } from "elysia";
import { repairRoutes } from "./repairs.routes";

/** Repair request routes under /v1. */
export const repairsV1 = new Elysia().use(repairRoutes);
