import { api, call } from "./api";

type Purpose = "id_document" | "media" | "lease_document";

/** POST /v1/uploads for a signed URL, PUT the file there, and return its key. */
export async function uploadFile(file: File, purpose: Purpose) {
  const { data: grant } = await call(
    api.v1.uploads.post({ purpose, fileName: file.name, contentType: file.type, sizeBytes: file.size }),
  );
  const res = await fetch(grant.uploadUrl, { method: grant.method, headers: grant.headers, body: file });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = `The upload failed (${res.status}).`;
    try {
      message = JSON.parse(text).error.message ?? message;
    } catch {}
    throw new Error(message);
  }
  return grant.key;
}
