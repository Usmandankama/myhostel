"use client";
import "./tour.css";
import { useEffect, useState } from "react";
import { PanoramaViewer, type Spot } from "@/components/panorama-viewer";
import { Done, ErrorBox } from "@/components/ui";
import { api, call } from "@/lib/api";
import { sceneName, useTour, type TourLink, type TourScene } from "@/lib/tour";
import { useAction } from "@/lib/use-api";

/**
 * Join 360° photos into a tour: click a doorway in one, then choose the photo it leads to.
 * `refresh` loads the same photos again, with new file links.
 */
export function TourEditor({ scenes, refresh, onChange }: { scenes: TourScene[]; refresh: () => Promise<TourScene[]>; onChange: () => void }) {
  const { current, go } = useTour(scenes, refresh);
  const act = useAction();
  const [picked, setPicked] = useState<Spot>();
  const [target, setTarget] = useState("");

  // Start with the first photo, and go back to it when the one showing is removed
  const first = scenes[0]?.id;
  const gone = !current || !scenes.some((s) => s.id === current.id);
  useEffect(() => {
    if (gone && first) go(first);
  }, [gone, first, go]);

  if (!current || gone) return null;
  const links = scenes.find((s) => s.id === current.id)!.links;
  const nameOf = (id: string) => sceneName(scenes, id);
  const free = scenes.filter((s) => s.id !== current.id && !links.some((l) => l.toId === s.id));
  const chosen = free.some((s) => s.id === target) ? target : (free[0]?.id ?? "");
  const walk = (id: string) => {
    setPicked(undefined);
    go(id);
  };
  const save = (next: TourLink[], message: string) =>
    act.run(async () => {
      await call(api.v1.media({ id: current.id }).links.put({ links: next }));
      setPicked(undefined);
      onChange();
      return message;
    });

  return (
    <div className="stack" style={{ ["--gap" as string]: "12px" }}>
      <div className="stack" style={{ ["--gap" as string]: "4px" }}>
        <h3 style={{ fontSize: 17 }}>360° tour</h3>
        <p className="small muted">
          {scenes.length === 1
            ? "Upload another 360° photo here to join the two with arrows."
            : "Click a doorway in the picture to add an arrow there. Click an arrow to follow it, as students do."}
        </p>
      </div>
      {scenes.length > 1 && (
        <div className="row" role="group" aria-label="360° photos" style={{ ["--gap" as string]: "6px" }}>
          {scenes.map((s) => (
            <button key={s.id} type="button" className={`btn sm${s.id === current.id ? " primary" : ""}`} aria-pressed={s.id === current.id} onClick={() => walk(s.id)}>
              {nameOf(s.id)}
            </button>
          ))}
        </div>
      )}
      <div className="tour-edit">
        <PanoramaViewer scene={current} links={links} nameOf={nameOf} onGo={walk} onPick={free.length ? setPicked : undefined} picked={picked} />
      </div>
      {picked && free.length > 0 && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const round = (n: number) => Math.round(n * 100) / 100;
            save([...links, { toId: chosen, yaw: round(picked.yaw), pitch: round(picked.pitch) }], `Arrow to ${nameOf(chosen)} added.`);
          }}
        >
          <label htmlFor="tour-target">This leads to</label>
          <select id="tour-target" className="input fixed" value={chosen} onChange={(e) => setTarget(e.target.value)}>
            {free.map((s) => <option key={s.id} value={s.id}>{nameOf(s.id)}</option>)}
          </select>
          <button className="btn primary sm" disabled={act.busy}>Add arrow</button>
          <button type="button" className="btn sm" onClick={() => setPicked(undefined)}>Cancel</button>
        </form>
      )}
      {links.length > 0 && (
        <ul className="tour-links">
          {links.map((l) => (
            <li key={l.toId}>
              <span>Arrow to <strong>{nameOf(l.toId)}</strong></span>
              <button type="button" className="btn sm danger" disabled={act.busy} aria-label={`Remove the arrow to ${nameOf(l.toId)}`} onClick={() => save(links.filter((x) => x !== l), "Arrow removed.")}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <ErrorBox error={act.error} />
      <Done message={act.done} />
    </div>
  );
}
