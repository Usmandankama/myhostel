"use client";
import "./tour.css";
import { useEffect, useRef } from "react";
import { PanoramaViewer } from "@/components/panorama-viewer";
import { sceneName, type TourGroup, type TourScene } from "@/lib/tour";

export function TourIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      <ellipse cx="10" cy="10" rx="7.5" ry="2.9" />
      <path d="M10 2.5c-2 2-3 4.6-3 7.5s1 5.5 3 7.5" />
    </svg>
  );
}

/** A residence's 360° tour, over the whole page. `current` comes from `useTour`. */
export function TourDialog({ title, groups, current, onGo, onClose }: { title: string; groups: TourGroup[]; current: TourScene; onGo: (id: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picked = useRef<HTMLButtonElement>(null);
  const group = groups.find((g) => g.scenes.some((s) => s.id === current.id));
  const nameOf = (id: string) => sceneName(group?.scenes ?? [], id);

  // A real modal: focus stays inside, Escape closes it, and focus goes back to the button that opened it
  useEffect(() => {
    const d = dialog.current;
    const opener = document.activeElement as HTMLElement | null;
    d?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      d?.close();
      // The browser does this itself only while the dialog is still on the page
      opener?.focus();
    };
  }, []);
  useEffect(() => {
    picked.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current.id]);

  return (
    <dialog
      ref={dialog}
      className="tour"
      aria-label={`360° tour of ${title}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <div>
          <strong>{nameOf(current.id)}</strong>
          <span>{title}{group ? ` · ${group.name}` : ""}</span>
        </div>
        <button className="lb-close" aria-label="Close the tour" onClick={onClose}>✕</button>
      </header>
      <PanoramaViewer scene={current} links={current.links} nameOf={nameOf} onGo={onGo} keyboard />
      {groups.reduce((n, g) => n + g.scenes.length, 0) > 1 && (
        <nav aria-label="Places in this tour">
          {groups.map((g) => (
            <div key={g.id} role="group" aria-label={g.name}>
              <span>{g.name}</span>
              {g.scenes.map((s) => (
                <button key={s.id} ref={s.id === current.id ? picked : undefined} aria-current={s.id === current.id || undefined} onClick={() => onGo(s.id)}>
                  {sceneName(g.scenes, s.id)}
                </button>
              ))}
            </div>
          ))}
        </nav>
      )}
    </dialog>
  );
}
