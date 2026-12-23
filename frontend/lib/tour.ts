import { useCallback, useEffect, useRef, useState } from "react";
import type { PropertyDetail } from "./listing";

/** An arrow to another panorama, in degrees from the middle of the picture. */
export interface TourLink {
  toId: string;
  yaw: number;
  pitch: number;
}

/** One place to stand in a tour. */
export interface TourScene {
  id: string;
  url: string;
  /** A smaller copy for phones, if there is one. */
  smallUrl: string | null;
  caption: string;
  links: TourLink[];
}

export interface TourGroup {
  /** The room type's id, or `shared` for the residence itself. */
  id: string;
  name: string;
  scenes: TourScene[];
}

type Detail = NonNullable<PropertyDetail["data"]>["data"];

/** A residence's 360° photos: its shared areas, then each room type on offer. */
export function tourGroups(p: Detail | undefined): TourGroup[] {
  if (!p) return [];
  return [
    { id: "shared", name: "Shared areas", scenes: p.media.filter((m) => m.kind === "panorama") },
    ...p.roomTypes.map((t) => ({ id: t.id, name: t.name, scenes: t.panoramas })),
  ].filter((g) => g.scenes.length > 0);
}

export const sceneName = (scenes: TourScene[], id: string) => {
  const i = scenes.findIndex((s) => s.id === id);
  return i < 0 ? "another room" : scenes[i]!.caption || `View ${i + 1}`;
};

/** File links work for 15 minutes; get new ones well before that. */
const FRESH_MS = 10 * 60_000;

/**
 * Which panorama is showing. `scenes` must keep its identity between renders until it is loaded again.
 * Moving on after the file links have aged fetches new ones first, with `refresh`.
 */
export function useTour(scenes: TourScene[], refresh: () => Promise<TourScene[]>) {
  const fetched = useRef({ scenes, at: Date.now() });
  const refreshRef = useRef(refresh);
  const turn = useRef(0);
  const [current, setCurrent] = useState<TourScene>();

  useEffect(() => {
    fetched.current = { scenes, at: Date.now() };
  }, [scenes]);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  const go = useCallback(async (id: string) => {
    const mine = ++turn.current;
    if (Date.now() - fetched.current.at > FRESH_MS) {
      try {
        const fresh = await refreshRef.current();
        fetched.current = { scenes: fresh, at: Date.now() };
      } catch {
        // Offline, perhaps. Try the link we have: the viewer says so if it doesn't load
      }
    }
    // A later click wins over one that was still fetching
    if (mine === turn.current) setCurrent(fetched.current.scenes.find((s) => s.id === id));
  }, []);

  const close = useCallback(() => {
    turn.current++;
    setCurrent(undefined);
  }, []);

  return { current, go, close };
}
