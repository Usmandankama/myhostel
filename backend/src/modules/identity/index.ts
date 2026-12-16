import { Elysia } from "elysia";
import { announcementRoutes } from "./announcements.routes";
import { auditRoutes } from "./audit.routes";
import { memberRoutes } from "./members.routes";
import { meRoutes } from "./me.routes";
import { notificationRoutes } from "./notifications.routes";
import { studentRoutes } from "./students.routes";

export { authRoutes } from "./auth.routes";

/** Identity routes under /v1. */
export const identityV1 = new Elysia()
  .use(meRoutes)
  .use(studentRoutes)
  .use(memberRoutes)
  .use(notificationRoutes)
  .use(announcementRoutes)
  .use(auditRoutes);
