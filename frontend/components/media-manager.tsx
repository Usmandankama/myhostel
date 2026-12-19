"use client";
import { Done, ErrorBox } from "@/components/ui";
import { api, call } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { useAction } from "@/lib/use-api";

type Media = { id: string; kind: string; url: string; caption: string; sortOrder: number };

/** Upload, caption, reorder and remove photos/videos of a property, room type or room. */
export function MediaManager({
  ownerType,
  ownerId,
  media,
  onChange,
}: {
  ownerType: "property" | "room_type" | "room";
  ownerId: string;
  media: Media[];
  onChange: () => void;
}) {
  const act = useAction();

  return (
    <section className="card stack">
      <h2 style={{ fontSize: 20 }}>Photos and videos</h2>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
        {media.map((m) => (
          <div key={m.id} className="stack" style={{ ["--gap" as string]: "6px" }}>
            {m.kind === "video" ? <video src={m.url} controls className="photo" /> : <img src={m.url} alt={m.caption} className="photo" />}
            <span className="small muted">{m.kind} · position {m.sortOrder}</span>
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
            const key = await uploadFile(file, "media");
            await call(api.v1.media.post({
              ownerType,
              ownerId,
              kind: f.get("kind") as "photo" | "video" | "panorama",
              key,
              caption: String(f.get("caption") ?? "") || undefined,
            }));
            form.reset();
            onChange();
            return "Uploaded.";
          });
        }}
      >
        <input type="file" name="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" required />
        <select name="kind" className="input" style={{ width: "auto" }}>
          <option value="photo">photo</option>
          <option value="video">video</option>
          <option value="panorama">panorama</option>
        </select>
        <input name="caption" className="input" style={{ width: 200 }} placeholder="Caption (optional)" />
        <button className="btn primary sm" disabled={act.busy}>{act.busy ? "Uploading…" : "Upload"}</button>
      </form>
      <ErrorBox error={act.error} />
      <Done message={act.done} />
    </section>
  );
}
