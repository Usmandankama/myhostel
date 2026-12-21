"use client";
import { useEffect, useState } from "react";

/** A same-site path to go to after signing in, or null. Rejects full URLs and `//host` links. */
export function safeNext(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

/** The `?next=` of the current page, once mounted. */
export function useNextParam() {
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => setNext(safeNext(new URLSearchParams(window.location.search).get("next"))), []);
  return next;
}

/** `/login` (or another auth page) that comes back to `next` afterwards. */
export const withNext = (path: string, next: string | null | undefined) =>
  next ? `${path}?next=${encodeURIComponent(next)}` : path;

/** The current page's path and query, once mounted, to come back to after signing in. */
export function useHere() {
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => setHere(window.location.pathname + window.location.search), []);
  return here;
}
