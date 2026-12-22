"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useProperties } from "@/components/property-picker";
import { Done, ErrorBox, Field, Loading, Pager, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STATUSES = ["available", "occupied", "maintenance", "blocked"] as const;
type Status = (typeof STATUSES)[number];

function Rooms() {
  const s = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const propertyId = params.get("propertyId") ?? "";
  const status = params.get("status") ?? "";
  const roomTypeId = params.get("roomTypeId") ?? "";
  const q = params.get("q") ?? "";
  const page = Number(params.get("page") ?? 1);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== "page") next.delete("page");
    router.replace(`${pathname}?${next}`);
  };

  const properties = useProperties();
  const types = useApi(() => api.v1["room-types"].get({ query: { pageSize: 100, sort: "name" } }), []);
  const list = useApi(
    () => api.v1.rooms.get({ query: {
      propertyId: propertyId || undefined,
      roomTypeId: roomTypeId || undefined,
      status: (status || undefined) as Status | undefined,
      q: q || undefined,
      page,
      pageSize: 25,
    } }),
    [propertyId, roomTypeId, status, q, page],
  );
  const [createProperty, setCreateProperty] = useState(propertyId);
  const blocks = useApi(() => (createProperty ? api.v1.properties({ id: createProperty }).blocks.get() : null), [createProperty]);
  const [editing, setEditing] = useState<string>();
  const create = useAction();
  const row = useAction();

  const propertyOptions = properties.data?.data.map((p) => ({ value: p.id, label: p.name })) ?? [];
  const typeOptions = types.data?.data.map((t) => ({ value: t.id, label: `${t.name} · ${rm(t.basePriceSen)}` })) ?? [];

  return (
    <>
      <h1 className="section-title">Rooms</h1>
      <div className="form-grid">
        <Select label="Property" name="f-property" value={propertyId} onChange={(v) => set("propertyId", v)} options={propertyOptions} empty="All properties" />
        <Select label="Room type" name="f-type" value={roomTypeId} onChange={(v) => set("roomTypeId", v)} options={typeOptions} empty="All types" />
        <Select label="Status" name="f-status" value={status} onChange={(v) => set("status", v)} options={STATUSES} empty="Any status" />
        <Field label="Room number" name="f-q" defaultValue={q} onKeyDown={(e) => e.key === "Enter" && set("q", e.currentTarget.value)} placeholder="Enter to search" />
      </div>
      <ErrorBox error={list.error ?? row.error} />
      <Done message={row.done} />
      <div className="table-box">
        <table className="t">
          <thead><tr><th>Room</th><th>Property · block</th><th>Type</th><th>Floor</th><th>Price</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.data?.data.map((r) =>
              editing === r.id ? (
                <tr key={r.id}>
                  <td colSpan={7}>
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = formValues(e.currentTarget);
                        row.run(async () => {
                          await call(api.v1.rooms({ id: r.id }).patch({
                            number: v.number,
                            floor: v.floor ? Number(v.floor) : undefined,
                            status: v.status as Status,
                            roomTypeId: v.roomTypeId,
                            priceOverrideSen: v.priceOverride ? toSen(v.priceOverride) : null,
                          }));
                          setEditing(undefined);
                          list.reload();
                          return `Room ${v.number ?? r.number} saved.`;
                        });
                      }}
                    >
                      <input className="input fixed" name="number" defaultValue={r.number} style={{ ["--w" as string]: "100px" }} aria-label="Number" />
                      <input className="input fixed" name="floor" type="number" defaultValue={r.floor} style={{ ["--w" as string]: "80px" }} aria-label="Floor" />
                      <select className="input fixed" name="roomTypeId" defaultValue={r.roomType.id} aria-label="Room type">
                        {typeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      <select className="input fixed" name="status" defaultValue={r.status} aria-label="Status">
                        {STATUSES.map((x) => <option key={x}>{x}</option>)}
                      </select>
                      <input className="input fixed" name="priceOverride" type="number" step="0.01" placeholder="Price override (RM)" defaultValue={r.priceOverrideSen !== null ? r.priceOverrideSen / 100 : ""} style={{ ["--w" as string]: "180px" }} />
                      <button className="btn primary sm" disabled={row.busy}>Save</button>
                      <button type="button" className="btn sm" onClick={() => setEditing(undefined)}>Cancel</button>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={r.id}>
                  <td><strong>{r.number}</strong></td>
                  <td data-label="Property · block">{r.property.name} · {r.block.name} <span className="small muted">({r.block.genderRestriction})</span></td>
                  <td data-label="Type">{r.roomType.name}</td>
                  <td data-label="Floor">{r.floor}</td>
                  <td data-label="Price">{rm(r.priceSen)}{r.priceOverrideSen !== null && <span className="badge accent" style={{ marginLeft: 6 }}>override</span>}</td>
                  <td data-label="Status"><StatusBadge value={r.status} /></td>
                  <td><button className="btn sm" onClick={() => setEditing(r.id)}>Edit</button></td>
                </tr>
              ),
            )}
            {list.data?.data.length === 0 && <tr><td colSpan={7} className="muted">No rooms match.</td></tr>}
          </tbody>
        </table>
      </div>
      {list.loading && <Loading />}
      <Pager page={list.data?.page} onPage={(n) => set("page", String(n))} />

      {s.isAdmin && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const v = formValues(form);
            create.run(async () => {
              await call(api.v1.rooms.post({
                blockId: v.blockId ?? "",
                roomTypeId: v.roomTypeId ?? "",
                number: v.number ?? "",
                floor: v.floor ? Number(v.floor) : undefined,
                status: (v.status ?? "available") as Status,
                priceOverrideSen: v.priceOverride ? toSen(v.priceOverride) : null,
              }));
              (form.elements.namedItem("number") as HTMLInputElement).value = "";
              list.reload();
              return `Room ${v.number} created.`;
            });
          }}
        >
          <h2 style={{ fontSize: 20 }}>New room</h2>
          <div className="form-grid">
            <Select label="Property" name="propertyId" value={createProperty} onChange={setCreateProperty} options={propertyOptions} empty="Choose…" />
            <Select label="Block" name="blockId" options={blocks.data?.data.map((b) => ({ value: b.id, label: `${b.name} (${b.genderRestriction})` })) ?? []} empty={blocks.data ? undefined : "Choose a property first"} error={create.error} key={createProperty} />
            <Select label="Room type" name="roomTypeId" options={typeOptions} error={create.error} />
            <Field label="Number" name="number" required error={create.error} placeholder="B-3-12" />
            <Field label="Floor" name="floor" type="number" error={create.error} />
            <Select label="Status" name="status" options={STATUSES} error={create.error} />
            <Field label="Price override (RM)" name="priceOverride" type="number" step="0.01" error={create.error} hint="Empty = the room type's price" />
          </div>
          <ErrorBox error={create.error} />
          <Done message={create.done} />
          <div><button className="btn primary" disabled={create.busy}>Create room</button></div>
        </form>
      )}
    </>
  );
}

export default function RoomsPage() {
  return (
    <Suspense>
      <Rooms />
    </Suspense>
  );
}
