import { treaty } from "@elysiajs/eden";
import type { App } from "../../backend/src/index";

/** Where code running on the Next.js server reaches this app; the port follows `PORT` (3000 locally). */
const SELF_URL = process.env.SELF_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;

/** The typed API client. Calls go through /bff, which adds the token and university. */
export const api = treaty<App>(typeof window === "undefined" ? `${SELF_URL}/bff` : `${window.location.origin}/bff`, {
  // Dates stay strings, as their types say. By default Eden turns them into Date objects, which date inputs show as empty.
  parseDate: false,
});

export interface ApiErrorBody {
  error: { code: string; message: string; fields: Record<string, string>; requestId: string };
}

/** The API's error body from an Eden error, or a stand-in for anything else. */
export function apiError(err: unknown): ApiErrorBody["error"] {
  const value = (err as { value?: unknown } | null)?.value ?? err;
  const body = value as Partial<ApiErrorBody> | undefined;
  if (body && typeof body === "object" && body.error?.code) return body.error;
  const message = value instanceof Error ? value.message : typeof value === "string" ? value : "Something went wrong.";
  return { code: "UNKNOWN", message, fields: {}, requestId: "" };
}

/** Unwraps an Eden result: returns the body, or throws the error for the caller's catch. */
export async function call<T>(promise: Promise<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await promise;
  if (error) throw error;
  return data as NonNullable<T>;
}
