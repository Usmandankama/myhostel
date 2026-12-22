import { openapi } from "@elysiajs/openapi";
import { Elysia, ValidationError } from "elysia";
import { env } from "./config/env";
import { ApiError } from "./lib/errors";
import { requestMeta } from "./middleware/request-meta";
import { bookingsV1 } from "./modules/bookings";
import { localStorageRoutes, uploadRoutes } from "./modules/files";
import { authRoutes, identityV1 } from "./modules/identity";
import { paymentsV1 } from "./modules/payments";
import { propertiesV1 } from "./modules/properties";
import { repairsV1 } from "./modules/repairs";

const errorBody = (code: string, message: string, requestId: string, fields: Record<string, string> = {}) => ({
  error: { code, message, fields, requestId },
});

/** `/emergencyContact/name` → `emergencyContact.name` */
const fieldName = (path: string) => path.replace(/^\//, "").replace(/\//g, ".") || "body";

export const app = new Elysia()
  .use(
    openapi({
      path: "/openapi",
      documentation: {
        info: {
          title: "MyHostel API",
          version: "1.0.0",
          description:
            "Called only by the Next.js server. Every /v1 route needs `Authorization: Bearer <accessToken>`; every /v1 route except /v1/me also needs `X-University-Id`. The exceptions are /v1/public/*, for browsing residences without signing in, which need neither.",
        },
        components: {
          securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
        },
        security: [{ bearer: [] }],
      },
    }),
  )
  .use(requestMeta)
  .onError(({ code, error, set }) => {
    const requestId = String(set.headers["x-request-id"] ?? "");

    if (error instanceof ApiError) {
      set.status = error.status;
      return errorBody(error.code, error.message, requestId, error.fields);
    }

    if (error instanceof ValidationError) {
      // A response that doesn't match its schema is our bug, not the caller's
      if (error.type === "response") {
        console.error(`[${requestId}] response failed its schema:`, error.all);
        set.status = 500;
        return errorBody("INTERNAL_ERROR", "Something went wrong on our side.", requestId);
      }
      const fields: Record<string, string> = {};
      for (const issue of error.all) {
        const key = "path" in issue && issue.path ? fieldName(issue.path) : error.type;
        fields[key] ??= ("summary" in issue && issue.summary) || issue.message;
      }
      set.status = 400;
      return errorBody("VALIDATION_FAILED", "Check the highlighted fields.", requestId, fields);
    }

    switch (code) {
      case "NOT_FOUND":
        set.status = 404;
        return errorBody("ROUTE_NOT_FOUND", "There's no such endpoint.", requestId);
      case "PARSE":
        set.status = 400;
        return errorBody("INVALID_BODY", "The request body isn't valid JSON.", requestId);
    }

    console.error(`[${requestId}]`, error);
    set.status = 500;
    return errorBody("INTERNAL_ERROR", "Something went wrong on our side.", requestId);
  })
  .get("/health", () => ({ data: { ok: true as const } }), { detail: { tags: ["Health"], hide: true } })
  .use(authRoutes)
  .use(localStorageRoutes)
  .group("/v1", (v1) => v1.use(identityV1).use(propertiesV1).use(bookingsV1).use(paymentsV1).use(repairsV1).use(uploadRoutes));

/** The API's type, for the frontend's Eden Treaty client. */
export type App = typeof app;

if (!env.isTest && env.jwtSecret === "change-me-to-a-long-random-string") {
  console.warn("[config] JWT_SECRET still has the example value. Set your own in backend/.env.");
}
