"use client";
import "@photo-sphere-viewer/core/index.css";
import "@photo-sphere-viewer/markers-plugin/index.css";
import "./tour.css";
import type { Viewer } from "@photo-sphere-viewer/core";
import type { MarkerConfig, MarkersPlugin } from "@photo-sphere-viewer/markers-plugin";
import { useEffect, useRef, useState } from "react";
import type { TourLink, TourScene } from "@/lib/tour";

export interface Spot {
  yaw: number;
  pitch: number;
}

const degrees = (radians: number) => (radians * 180) / Math.PI;
/** The viewer counts 0 to 360; we store -180 to 180. */
const signed = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const at = (spot: Spot) => ({ yaw: `${spot.yaw}deg`, pitch: `${spot.pitch}deg` });

/** Phones, and anyone saving data, get the smaller file. */
function pickUrl(scene: TourScene) {
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  return scene.smallUrl && (saveData || window.matchMedia("(max-width: 900px)").matches) ? scene.smallUrl : scene.url;
}

function arrow(name: string, go: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tour-arrow";
  // The viewer sets the button's own display, so the layout goes on a span inside it
  const content = document.createElement("span");
  content.className = "tour-arrow-in";
  content.innerHTML = '<svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 12.5l6-6 6 6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const text = document.createElement("span");
  text.textContent = name;
  content.append(text);
  button.append(content);
  button.setAttribute("aria-label", `Go to ${name}`);
  // The viewer turns mouse and touch into "select-marker"; it knows nothing of the keyboard
  button.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    go();
  });
  return button;
}

/**
 * Look around in a 360° photo, with arrows to other ones. Drag, swipe, or use the arrow keys.
 * With `onPick`, clicking anywhere else in the picture reports where; `picked` marks that spot.
 */
export function PanoramaViewer({
  scene,
  links,
  nameOf,
  onGo,
  onPick,
  picked,
  keyboard = false,
}: {
  scene: TourScene;
  links: TourLink[];
  nameOf: (id: string) => string;
  onGo: (id: string) => void;
  onPick?: (spot: Spot) => void;
  picked?: Spot;
  /** Listen to the arrow keys all the time, not just in full screen. For when the viewer covers the page. */
  keyboard?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<{ viewer: Viewer; markers: MarkersPlugin }>();
  const [unsupported, setUnsupported] = useState(false);
  /** The scene whose picture is on screen, once loaded. */
  const [shown, setShown] = useState<string>();
  const cameFrom = useRef<string>(undefined);
  const handlers = useRef({ onGo, onPick });
  useEffect(() => {
    handlers.current = { onGo, onPick };
  });

  useEffect(() => {
    let live = true;
    let made: Viewer | undefined;
    (async () => {
      const [core, plugin] = await Promise.all([import("@photo-sphere-viewer/core"), import("@photo-sphere-viewer/markers-plugin")]);
      if (!live || !box.current) return;
      try {
        made = new core.Viewer({
          container: box.current,
          // Files we shrink lose their camera data; ignore it everywhere so both copies line up
          adapter: core.EquirectangularAdapter.withConfig({ useXmpData: false }),
          plugins: [plugin.MarkersPlugin],
          navbar: ["zoom", "move", "fullscreen"],
          defaultZoomLvl: 20,
          keyboard: keyboard ? "always" : "fullscreen",
          // Inside a page, plain scrolling should still scroll the page
          mousewheelCtrlKey: !keyboard,
          lang: { loadError: "This 360° photo couldn't be loaded. Check your connection, then choose it again.", ctrlZoom: "Hold Ctrl and scroll to zoom" },
        });
      } catch (e) {
        console.error(e);
        if (live) setUnsupported(true);
        return;
      }
      const markers = made.getPlugin<MarkersPlugin>(plugin.MarkersPlugin);
      markers.addEventListener("select-marker", ({ marker }) => {
        if (marker.id !== "picked") handlers.current.onGo(marker.id);
      });
      made.addEventListener("click", ({ data }) => {
        if (data.rightclick || data.marker) return;
        handlers.current.onPick?.({ yaw: signed(degrees(data.yaw)), pitch: degrees(data.pitch) });
      });
      setViewer({ viewer: made, markers });
    })().catch((e) => {
      console.error(e);
      if (live) setUnsupported(true);
    });
    return () => {
      live = false;
      made?.destroy();
      setViewer(undefined);
      setShown(undefined);
    };
  }, [keyboard]);

  // Load the picture
  useEffect(() => {
    if (!viewer) return;
    let live = true;
    setShown(undefined);
    // Walking in from another room: face away from the door you came through
    const door = scene.links.find((l) => l.toId === cameFrom.current);
    const position = door ? at({ yaw: signed(door.yaw + 180), pitch: 0 }) : at({ yaw: 0, pitch: 0 });
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewer.viewer
      .setPanorama(pickUrl(scene), { position, transition: still ? false : { effect: "fade", rotation: false, speed: 500 } })
      .then((done) => {
        if (!live || !done) return;
        cameFrom.current = scene.id;
        setShown(scene.id);
      })
      .catch(() => {
        /* the viewer shows loadError */
      });
    return () => {
      live = false;
    };
    // The arrows have their own effect: changing them mustn't reload the picture
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, scene.id, scene.url]);

  // Place the arrows
  const names = links.map((l) => nameOf(l.toId));
  const key = JSON.stringify([links, names, picked]);
  useEffect(() => {
    if (!viewer) return;
    const marks: MarkerConfig[] =
      shown === scene.id
        ? links.map((l, i) => ({ id: l.toId, position: at(l), anchor: "center center", element: arrow(names[i]!, () => handlers.current.onGo(l.toId)) }))
        : [];
    if (shown === scene.id && picked) marks.push({ id: "picked", position: at(picked), anchor: "center center", html: '<span class="tour-picked"></span>', size: { width: 28, height: 28 } });
    if (marks.length) viewer.markers.setMarkers(marks);
    else viewer.markers.clearMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, shown, scene.id, key]);

  if (unsupported) {
    return (
      <div className="tour-view tour-fallback">
        <p>This browser can't show 360° photos. Here's the flat picture instead.</p>
        <img src={scene.smallUrl ?? scene.url} alt={scene.caption} />
      </div>
    );
  }
  return <div className={`tour-view${onPick ? " picking" : ""}`} ref={box} role="region" aria-label={`360° view: ${nameOf(scene.id)}`} />;
}
