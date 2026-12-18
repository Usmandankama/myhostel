import type { Transaction } from "sequelize";
import { Upload, type Role, type UploadPurpose } from "../models";
import { badRequest, conflict } from "./errors";
import { storage } from "./storage";

const MB = 1024 * 1024;
const IMAGES = ["image/jpeg", "image/png", "image/webp"];
const VIDEOS = ["video/mp4", "video/webm", "video/quicktime"];

interface PurposeRule {
  /** Who may upload for this purpose. */
  roles: readonly Role[];
  /** Allowed content types and the largest size for each. */
  types: Record<string, number>;
}

const sizes = (types: string[], max: number) => Object.fromEntries(types.map((t) => [t, max]));

export const UPLOAD_RULES: Record<UploadPurpose, PurposeRule> = {
  /** A student's ID card, for their profile. */
  id_document: { roles: ["student"], types: sizes([...IMAGES, "application/pdf"], 10 * MB) },
  /** Photos, panoramas and videos of properties, room types and rooms. */
  media: { roles: ["uni_admin"], types: { ...sizes(IMAGES, 20 * MB), ...sizes(VIDEOS, 200 * MB) } },
  /** A scanned head lease agreement. */
  lease_document: { roles: ["uni_admin"], types: sizes([...IMAGES, "application/pdf"], 20 * MB) },
};

export const isImage = (contentType: string) => IMAGES.includes(contentType);
export const isVideo = (contentType: string) => VIDEOS.includes(contentType);

/** `My Lease (v2).PDF` → `my-lease-v2-.pdf` */
export function safeFileName(name: string) {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(-100);
  return cleaned || "file";
}

/**
 * Checks that `key` came from POST /v1/uploads in this university, for this purpose (and,
 * when `userId` is given, by that user), and that the file has been uploaded.
 * `field` names the request field in the 400 error.
 */
export async function claimUpload(
  key: string,
  opts: { universityId: string; purpose: UploadPurpose; userId?: string; field: string },
  transaction?: Transaction,
) {
  const upload = await Upload.findOne({ where: { key, universityId: opts.universityId }, transaction });
  if (!upload || upload.purpose !== opts.purpose || (opts.userId && upload.userId !== opts.userId)) {
    throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
      [opts.field]: "Upload the file with POST /v1/uploads first, and send the key it returns.",
    });
  }
  if (!(await storage.exists(key))) {
    throw conflict("UPLOAD_NOT_FINISHED", "The file hasn't finished uploading. Try again in a moment.");
  }
  return upload;
}
