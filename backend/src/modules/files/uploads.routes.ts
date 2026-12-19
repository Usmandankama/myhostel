import { Elysia, t } from "elysia";
import { badRequest, forbidden } from "../../lib/errors";
import { DateTime, dataOf, errorResponses, iso, oneOf } from "../../lib/http";
import { storage, UPLOAD_URL_TTL_SECONDS } from "../../lib/storage";
import { safeFileName, UPLOAD_RULES } from "../../lib/uploads";
import { auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Upload, UPLOAD_PURPOSES } from "../../models";

const UploadTicketSchema = t.Object({
  /** Send this in the related request, e.g. `idDocumentKey` or `POST /v1/media`'s `key`. */
  key: t.String(),
  /** `PUT` the file here. */
  uploadUrl: t.String(),
  method: t.Literal("PUT"),
  /** Send exactly these headers with the upload. */
  headers: t.Object({ "Content-Type": t.String() }),
  expiresAt: DateTime,
});

const formatSize = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export const uploadRoutes = new Elysia({ prefix: "/uploads", tags: ["Files"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .post(
    "",
    async ({ user, university, membership, body, set }) => {
      const rule = UPLOAD_RULES[body.purpose];
      if (!rule.roles.includes(membership.role)) {
        throw forbidden("Your role can't upload this kind of file.", "ROLE_NOT_ALLOWED");
      }
      const contentType = body.contentType.toLowerCase().split(";")[0]!.trim();
      const maxBytes = rule.types[contentType];
      if (!maxBytes) {
        throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
          contentType: `This file type isn't accepted here. Use one of: ${Object.keys(rule.types).join(", ")}.`,
        });
      }
      if (body.sizeBytes > maxBytes) {
        throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
          sizeBytes: `The file is too large. The limit is ${formatSize(maxBytes)}.`,
        });
      }

      const key = `${university.id}/${body.purpose}/${crypto.randomUUID()}/${safeFileName(body.fileName)}`;
      await Upload.create({
        universityId: university.id,
        userId: user.id,
        key,
        purpose: body.purpose,
        fileName: body.fileName,
        contentType,
        sizeBytes: body.sizeBytes,
      });
      set.status = 201;
      return {
        data: {
          key,
          uploadUrl: storage.uploadUrl(key, contentType, body.sizeBytes),
          method: "PUT" as const,
          headers: { "Content-Type": contentType },
          expiresAt: iso(new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000)),
        },
      };
    },
    {
      member: "any",
      body: t.Object({
        /** `id_document` (students), `media` and `lease_document` (admins). */
        purpose: oneOf(UPLOAD_PURPOSES),
        fileName: t.String({ minLength: 1, maxLength: 200 }),
        contentType: t.String({ minLength: 3, maxLength: 100 }),
        sizeBytes: t.Integer({ minimum: 1 }),
      }),
      response: { 201: dataOf(UploadTicketSchema) },
      detail: {
        summary: "Get a signed URL to upload a file to",
        description:
          "The browser `PUT`s the file to `uploadUrl` with the returned `Content-Type` within 15 minutes, then the form sends `key`. " +
          "Accepted: id_document — JPEG, PNG, WebP or PDF up to 10 MB; media — JPEG, PNG or WebP up to 20 MB, MP4, WebM or MOV up to 200 MB; " +
          "lease_document — JPEG, PNG, WebP or PDF up to 20 MB.",
      },
    },
  );
