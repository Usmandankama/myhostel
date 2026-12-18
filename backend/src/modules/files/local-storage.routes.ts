import { Elysia } from "elysia";
import { env } from "../../config/env";
import { ApiError, forbidden } from "../../lib/errors";
import { localPath, storage, verifyLocalGrant, writeLocal } from "../../lib/storage";

// Stands in for the S3 bucket when S3_BUCKET is empty (development and tests only):
// the browser PUTs uploads here and loads files from here, with the signed links the API hands out.

const cors = {
  "access-control-allow-origin": env.webUrl,
  "access-control-allow-methods": "GET, PUT",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "600",
};

const notFound = () => new ApiError(404, "NOT_FOUND", "This file was not found.");

export const localStorageRoutes = new Elysia({ prefix: "/storage", detail: { hide: true } })
  .onBeforeHandle(({ set }) => {
    if (storage.driver !== "local") throw notFound();
    Object.assign(set.headers, cors);
  })

  .options("/*", ({ set }) => {
    set.status = 204;
  })

  .put(
    "/*",
    async ({ params, query, request, set }) => {
      const key = params["*"];
      const contentType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      const maxBytes = Number(query.max);
      const valid =
        !!localPath(key) &&
        contentType === query.type &&
        verifyLocalGrant(
          { method: "PUT", key, expires: Number(query.expires), contentType, maxBytes },
          String(query.sig ?? ""),
        );
      if (!valid) throw forbidden("This upload link is invalid or has expired.", "UPLOAD_LINK_INVALID");

      const body = await request.blob();
      if (body.size === 0 || body.size > maxBytes) {
        throw new ApiError(413, "FILE_TOO_LARGE", "The file is empty or larger than the size you declared.");
      }
      await writeLocal(key, body);
      set.status = 200;
      return "";
    },
    { parse: "none" },
  )

  .get("/*", async ({ params, query }) => {
    const key = params["*"];
    const valid =
      !!localPath(key) &&
      verifyLocalGrant({ method: "GET", key, expires: Number(query.expires), contentType: "", maxBytes: 0 }, String(query.sig ?? ""));
    if (!valid) throw forbidden("This file link is invalid or has expired.", "FILE_LINK_INVALID");
    const file = Bun.file(localPath(key)!);
    if (!(await file.exists())) throw notFound();
    return file;
  });
