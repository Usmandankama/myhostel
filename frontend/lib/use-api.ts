"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiError } from "./api";

type Result = { data: unknown; error: unknown };

/** Runs an API call when `deps` change. `data` is the response body (`{ data, page? }`). */
export function useApi<R extends Result>(fn: () => Promise<R> | null, deps: unknown[]) {
  const [data, setData] = useState<NonNullable<R["data"]>>();
  const [error, setError] = useState<ReturnType<typeof apiError>>();
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let live = true;
    const p = fnRef.current();
    if (!p) {
      setLoading(false);
      return;
    }
    setLoading(true);
    p.then(
      (r) => {
        if (!live) return;
        if (r.error) {
          setError(apiError(r.error));
          setData(undefined);
        } else {
          setError(undefined);
          setData(r.data as NonNullable<R["data"]>);
        }
        setLoading(false);
      },
      (e) => {
        if (!live) return;
        setError(apiError(e));
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

/** Wraps a submit handler: tracks busy state, the API error and a success message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof apiError>>();
  const [done, setDone] = useState<string>();

  const run = useCallback(async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError(undefined);
    setDone(undefined);
    try {
      const msg = await fn();
      if (msg) setDone(msg);
      return true;
    } catch (e) {
      setError(apiError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, done, run, setError, setDone };
}
