// Object storage. Browsers upload and download files directly with short-lived signed URLs;
// the API only hands the URLs out and keeps the keys.
//
// With S3_BUCKET set, files go to that S3-compatible bucket (AWS S3, Cloudflare R2, MinIO…).
// Without it, they're kept on disk in STORAGE_DIR and served by this API at /storage/*,
// which is for development and tests only.
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { S3Client } from "bun";
import { env } from "../config/env";

/** How long upload and download links work. */
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;
export const FILE_URL_TTL_SECONDS = 15 * 60;

/** Keys the API generates: `<universityId>/<purpose>/<uuid>/<file-name>`. Nothing else is accepted. */
export const KEY_PATTERN = /^[0-9a-f-]{36}\/[a-z_]+\/[0-9a-f-]{36}\/[a-z0-9][a-z0-9._-]{0,99}$/;

export interface Storage {
  readonly driver: "s3" | "local";
  /** A URL the browser `PUT`s the file to, with this exact `Content-Type`. */
  uploadUrl(key: string, contentType: string, maxBytes: number): string;
  downloadUrl(key: string): string;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}

// ---------- S3 ----------

function s3Storage(): Storage {
  const client = new S3Client({
    bucket: env.s3.bucket,
    endpoint: env.s3.endpoint,
    region: env.s3.region,
    accessKeyId: env.s3.accessKeyId,
    secretAccessKey: env.s3.secretAccessKey,
  });
  return {
    driver: "s3",
    // S3 presigned PUTs can't cap the size; the declared size is checked when the URL is issued.
    uploadUrl: (key, contentType) =>
      client.presign(key, { method: "PUT", expiresIn: UPLOAD_URL_TTL_SECONDS, type: contentType }),
    downloadUrl: (key) => client.presign(key, { method: "GET", expiresIn: FILE_URL_TTL_SECONDS }),
    exists: (key) => client.exists(key),
    remove: async (key) => {
      await client.delete(key);
    },
  };
}

// ---------- Local disk ----------

const localRoot = resolve(env.storageDir);
const signingKey = createHmac("sha256", env.jwtSecret).update("myhostel-local-storage").digest();

const sign = (parts: (string | number)[]) =>
  createHmac("sha256", signingKey).update(parts.join("\n")).digest("base64url");

/** Absolute path of a key on disk, or null if the key isn't one we'd generate. */
export function localPath(key: string): string | null {
  if (!KEY_PATTERN.test(key)) return null;
  const path = resolve(localRoot, key);
  return path.startsWith(localRoot) ? path : null;
}

export interface LocalGrant {
  method: "PUT" | "GET";
  key: string;
  expires: number;
  contentType: string;
  maxBytes: number;
}

/** Checks a /storage/* link's signature and expiry. */
export function verifyLocalGrant(grant: LocalGrant, signature: string): boolean {
  if (!Number.isFinite(grant.expires) || grant.expires * 1000 < Date.now()) return false;
  const expected = Buffer.from(sign([grant.method, grant.key, grant.expires, grant.contentType, grant.maxBytes]));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function localUrl(grant: Omit<LocalGrant, "expires">, ttl: number) {
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const sig = sign([grant.method, grant.key, expires, grant.contentType, grant.maxBytes]);
  const query = new URLSearchParams({ expires: String(expires), sig });
  if (grant.method === "PUT") {
    query.set("type", grant.contentType);
    query.set("max", String(grant.maxBytes));
  }
  return `${env.publicApiUrl}/storage/${grant.key}?${query}`;
}

function localStorage(): Storage {
  return {
    driver: "local",
    uploadUrl: (key, contentType, maxBytes) =>
      localUrl({ method: "PUT", key, contentType, maxBytes }, UPLOAD_URL_TTL_SECONDS),
    downloadUrl: (key) => localUrl({ method: "GET", key, contentType: "", maxBytes: 0 }, FILE_URL_TTL_SECONDS),
    exists: async (key) => {
      const path = localPath(key);
      return !!path && (await Bun.file(path).exists());
    },
    remove: async (key) => {
      const path = localPath(key);
      if (path) await rm(path, { force: true });
    },
  };
}

/** Writes an uploaded file for the local driver. */
export async function writeLocal(key: string, body: Blob) {
  const path = localPath(key)!;
  await mkdir(dirname(path), { recursive: true });
  await Bun.write(path, body);
}

export const storage: Storage = env.s3.bucket ? s3Storage() : localStorage();

/** A short-lived link to a stored file, or null. */
export const fileUrl = (key: string | null | undefined) => (key ? storage.downloadUrl(key) : null);
