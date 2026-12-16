import { Elysia } from "elysia";

export interface RequestMeta {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

const newRequestId = () => `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

/**
 * Gives every request an id (returned in the `X-Request-Id` header and in error bodies) and
 * collects the caller's IP and browser for the audit log.
 *
 * The Next.js server is the only caller, so it must pass the browser's details on:
 * `X-Forwarded-For` (the browser's IP) and `User-Agent`. Never expose the API directly to the
 * internet with this trust in place.
 */
export const requestMeta = new Elysia({ name: "request-meta" })
  .onRequest(({ set, request }) => {
    const incoming = request.headers.get("x-request-id");
    set.headers["x-request-id"] = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : newRequestId();
  })
  .derive({ as: "global" }, ({ request, server, set }): { meta: RequestMeta } => {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    return {
      meta: {
        requestId: String(set.headers["x-request-id"] ?? newRequestId()),
        ip: forwarded || server?.requestIP(request)?.address || null,
        userAgent: request.headers.get("user-agent"),
      },
    };
  });
