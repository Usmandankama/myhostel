"use client";
import { useEffect, useRef, useState } from "react";
import { MediaManager } from "@/components/media-manager";
import { Done, ErrorBox, Field, Loading, Pager, Select } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues, perPeriod, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

type Period = "month" | "semester" | "session";

function body(form: HTMLFormElement) {
  const v = formValues(form);
  return {
    name: v.name ?? "",
    capacity: Number(v.capacity ?? 1),
    basePriceSen: toSen(v.basePrice) ?? 0,
    billingPeriod: v.billingPeriod as Period,
    amenities: (v.amenities ?? "").split(",").map((a) => a.trim()).filter(Boolean),
    description: v.description ?? "",
  };
}

type RoomType = { name?: string; capacity?: number; basePriceSen?: number; billingPeriod?: string; amenities?: string[]; description?: string };

function Fields({ t = {}, error }: { t?: RoomType; error?: ReturnType<typeof useAction>["error"] }) {
  return (
    <>
      <div className="form-grid">
        <Field label="Name" name="name" required defaultValue={t.name} error={error} />
        <Field label="Sleeps" name="capacity" type="number" min="1" required defaultValue={t.capacity ?? 1} error={error} />
        <Field label="Base price (RM)" name="basePrice" type="number" step="0.01" min="0" required defaultValue={t.basePriceSen !== undefined ? t.basePriceSen / 100 : ""} error={error} />
        <Select label="Billed per" name="billingPeriod" options={["month", "semester", "session"]} defaultValue={t.billingPeriod} error={error} />
      </div>
      <Field label="Amenities" name="amenities" defaultValue={t.amenities?.join(", ")} hint="Comma separated" error={error} />
      <Field label="Description" name="description" error={error}><textarea name="description" defaultValue={t.description} /></Field>
    </>
  );
}

export default function RoomTypesPage() {
  const s = useSession();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const list = useApi(() => api.v1["room-types"].get({ query: { page, pageSize: 20, sort: "name" } }), [page]);
  const one = useApi(() => (selected ? api.v1["room-types"]({ id: selected }).get() : null), [selected]);
  const create = useAction();
  const edit = useAction();
  const t = one.data?.data;
  // The form opens below the list, out of sight on a phone
  const editor = useRef<HTMLFormElement>(null);
  useEffect(() => { editor.current?.scrollIntoView({ block: "start" }); }, [t?.id]);

  return (
    <>
      <h1 className="section-title">Room types</h1>
      <ErrorBox error={list.error} />
      <div className="table-box">
        <table className="t">
          <thead><tr><th>Name</th><th>Sleeps</th><th>Base price</th><th>Rooms</th><th>Amenities</th></tr></thead>
          <tbody>
            {list.data?.data.map((r) => (
              <tr key={r.id} className={`clickable ${selected === r.id ? "selected" : ""}`} onClick={() => setSelected(r.id)}>
                <td>{r.name}</td><td data-label="Sleeps">{r.capacity}</td><td data-label="Base price">{rm(r.basePriceSen)} {perPeriod(r.billingPeriod)}</td><td data-label="Rooms">{r.roomCount}</td><td data-label="Amenities" className="small">{r.amenities.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.loading && <Loading />}
      <Pager page={list.data?.page} onPage={setPage} />

      {selected && (
        <>
          <ErrorBox error={one.error} />
          {t && s.isAdmin && (
            <form
              className="card stack"
              ref={editor}
              key={t.updatedAt}
              onSubmit={(e) => {
                e.preventDefault();
                const b = body(e.currentTarget);
                edit.run(async () => {
                  await call(api.v1["room-types"]({ id: t.id }).patch(b));
                  one.reload();
                  list.reload();
                  return "Saved.";
                });
              }}
            >
              <div className="row between"><h2 style={{ fontSize: 20 }}>Edit {t.name}</h2><button type="button" className="btn sm" onClick={() => setSelected(undefined)}>Close</button></div>
              <Fields t={t} error={edit.error} />
              <ErrorBox error={edit.error} />
              <Done message={edit.done} />
              <div><button className="btn primary" disabled={edit.busy}>Save</button></div>
            </form>
          )}
          {t && s.isAdmin && <MediaManager ownerType="room_type" ownerId={t.id} media={t.media} onChange={one.reload} />}
        </>
      )}

      {s.isAdmin && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const b = body(form);
            create.run(async () => {
              await call(api.v1["room-types"].post(b));
              form.reset();
              list.reload();
              return "Room type created.";
            });
          }}
        >
          <h2 style={{ fontSize: 20 }}>New room type</h2>
          <Fields error={create.error} />
          <ErrorBox error={create.error} />
          <Done message={create.done} />
          <div><button className="btn primary" disabled={create.busy}>Create</button></div>
        </form>
      )}
    </>
  );
}
