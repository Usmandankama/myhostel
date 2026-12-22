"use client";
import { useMemo } from "react";
import { TourEditor } from "@/components/tour-editor";
import { Done, ErrorBox } from "@/components/ui";
import { api, call } from "@/lib/api";
import { preparePanorama } from "@/lib/panorama";
import type { TourLink } from "@/lib/tour";
import { uploadFile } from "@/lib/upload";
import { useAction } from "@/lib/use-api";

type Kind = "photo" | "video" | "panorama";
type OwnerType = "property" | "room_type" | "room";
type Media = { id: string; kind: Kind; url: string; smallUrl: string | null; caption: string; sortOrder: number; links: TourLink[] };

const KINDS: Record<Kind, string> = { photo: "Photo", video: "Video", panorama: "360° photo" };
const panoramas = (media: Media[]) => media.filter((m) => m.kind === "panorama");

/** The same media again, with new file links. */
async function loadMedia(ownerType: OwnerType, id: string): Promise<Media[]> {
  if (ownerType === "property") return (await call(api.v1.properties({ id }).get())).data.media;
  if (ownerType === "room_type") return (await call(api.v1["room-types"]({ id }).get())).data.media;
  return (await call(api.v1.rooms({ id }).get())).data.media;
}

/** Upload, caption, reorder and remove photos, videos and 360° photos of a property, room type or room. */
export function MediaManager({
  ownerType,
  ownerId,
  media,
  onChange,
}: {
  ownerType: OwnerType;
  ownerId: string;
  media: Media[];
  onChange: () => void;
}) {
  const act = useAction();
  const scenes = useMemo(() => panoramas(media), [media]);

  return (
    <section className="card stack">
      <h2 style={{ fontSize: 20 }}>Photos and videos</h2>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
        {media.map((m) => (
          <div key={m.id} className="stack" style={{ ["--gap" as string]: "6px" }}>
            {m.kind === "video" ? <video src={m.url} controls className="photo" /> : <img src={m.smallUrl ?? m.url} alt={m.caption} className="photo" />}
            <span className="small muted">{KINDS[m.kind]} · position {m.sortOrder}</span>
            <input
              className="input"
              defaultValue={m.caption}
              placeholder="Caption"
              onBlur={(e) => {
                if (e.target.value === m.caption) return;
                act.run(async () => {
                  await call(api.v1.media({ id: m.id }).patch({ caption: e.target.value }));
                  onChange();
                  return "Caption saved.";
                });
              }}
            />
            <div className="row" style={{ ["--gap" as string]: "6px" }}>
              <button className="btn sm" onClick={() => act.run(async () => { await call(api.v1.media({ id: m.id }).patch({ sortOrder: Math.max(0, m.sortOrder - 1) })); onChange(); })}>←</button>
              <button className="btn sm" onClick={() => act.run(async () => { await call(api.v1.media({ id: m.id }).patch({ sortOrder: m.sortOrder + 1 })); onChange(); })}>→</button>
              <button className="btn sm danger" onClick={() => { if (confirm("Remove this file?")) act.run(async () => { await call(api.v1.media({ id: m.id }).delete()); onChange(); return "Removed."; }); }}>Remove</button>
            </div>
          </div>
        ))}
        {media.length === 0 && <p className="muted small">None yet. The first photo becomes the cover.</p>}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const file = f.get("file") as File | null;
          if (!file || !file.size) return;
          act.run(async () => {
            const kind = f.get("kind") as Kind;
            const { full, small } = kind === "panorama" ? await preparePanorama(file) : { full: file, small: undefined };
            const [key, smallKey] = await Promise.all([uploadFile(full, "media"), small && uploadFile(small, "media")]);
            await call(api.v1.media.post({
              ownerType,
              ownerId,
              kind,
              key,
              smallKey,
              caption: String(f.get("caption") ?? "") || undefined,
            }));
            form.reset();
            onChange();
            return "Uploaded.";
          });
        }}
      >
        <input type="file" name="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" required />
        <select name="kind" className="input fixed">
          {Object.entries(KINDS).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
        </select>
        <input name="caption" className="input fixed" style={{ ["--w" as string]: "200px" }} placeholder="Caption (optional)" />
        <button className="btn primary sm" disabled={act.busy}>{act.busy ? "Uploading…" : "Upload"}</button>
      </form>
      <ErrorBox error={act.error} />
      <Done message={act.done} />
      {scenes.length > 0 && <TourEditor scenes={scenes} refresh={async () => panoramas(await loadMedia(ownerType, ownerId))} onChange={onChange} />}
    </section>
  );
}
