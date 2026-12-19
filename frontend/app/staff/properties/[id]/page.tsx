"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { MediaManager } from "@/components/media-manager";
import { PropertyFields, propertyBody } from "@/components/property-form";
import { Done, ErrorBox, Field, Loading, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, formValues, perPeriod, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { uploadFile } from "@/lib/upload";
import { useAction, useApi } from "@/lib/use-api";

type Gender = "male" | "female" | "mixed";

export default function PropertyDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const res = useApi(() => api.v1.properties({ id }).get(), [id]);
  const leases = useApi(() => (s.isAdmin ? api.v1.properties({ id })["head-leases"].get() : null), [id, s.isAdmin]);
  const edit = useAction();
  const blocks = useAction();
  const lease = useAction();
  const [editingBlock, setEditingBlock] = useState<string>();
  const p = res.data?.data;

  if (res.loading && !p) return <Loading />;
  if (!p) return <ErrorBox error={res.error} />;

  return (
    <>
      <div className="row between">
        <div className="stack" style={{ ["--gap" as string]: "4px" }}>
          <Link className="small" href="/staff/properties">← Properties</Link>
          <h1 className="section-title">{p.name} <StatusBadge value={p.status} /></h1>
        </div>
        <div className="row">
          <Link className="btn" href={`/residences/${p.id}`}>Student view</Link>
          <Link className="btn" href={`/staff/rooms?propertyId=${p.id}`}>Rooms</Link>
        </div>
      </div>

      <section className="card stack">
        <h2 style={{ fontSize: 20 }}>Room types on offer</h2>
        {p.roomTypes.length === 0 ? <p className="small muted">No rooms yet. Add blocks, then rooms.</p> : (
          <div className="row">
            {p.roomTypes.map((t) => (
              <span key={t.id} className="badge">{t.name}: {t.availableRooms}/{t.rooms} free · {rm(t.priceFromSen)}{t.priceToSen !== t.priceFromSen ? `–${rm(t.priceToSen)}` : ""} {perPeriod(t.billingPeriod)}</span>
            ))}
          </div>
        )}
      </section>

      {s.isAdmin && (
        <form
          className="card stack"
          key={p.updatedAt}
          onSubmit={(e) => {
            e.preventDefault();
            const body = propertyBody(e.currentTarget);
            edit.run(async () => {
              await call(api.v1.properties({ id }).patch(body));
              res.reload();
              return "Saved.";
            });
          }}
        >
          <h2 style={{ fontSize: 20 }}>Details</h2>
          <PropertyFields values={p} error={edit.error} />
          <ErrorBox error={edit.error} />
          <Done message={edit.done} />
          <div><button className="btn primary" disabled={edit.busy}>Save changes</button></div>
        </form>
      )}

      <section className="card stack">
        <h2 style={{ fontSize: 20 }}>Blocks</h2>
        <div className="table-box">
          <table className="t">
            <thead><tr><th>Name</th><th>Gender</th><th>Rooms</th><th></th></tr></thead>
            <tbody>
              {p.blocks.map((b) =>
                editingBlock === b.id ? (
                  <tr key={b.id}>
                    <td colSpan={4}>
                      <form
                        className="row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = formValues(e.currentTarget);
                          blocks.run(async () => {
                            await call(api.v1.blocks({ id: b.id }).patch({ name: v.name, genderRestriction: v.genderRestriction as Gender }));
                            setEditingBlock(undefined);
                            res.reload();
                            return "Block saved.";
                          });
                        }}
                      >
                        <input className="input" name="name" defaultValue={b.name} style={{ width: 200 }} />
                        <select className="input" name="genderRestriction" defaultValue={b.genderRestriction} style={{ width: "auto" }}>
                          <option>mixed</option><option>female</option><option>male</option>
                        </select>
                        <button className="btn primary sm">Save</button>
                        <button type="button" className="btn sm" onClick={() => setEditingBlock(undefined)}>Cancel</button>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={b.id}>
                    <td>{b.name}</td><td>{b.genderRestriction}</td><td>{b.roomCount}</td>
                    <td>{s.isAdmin && <button className="btn sm" onClick={() => setEditingBlock(b.id)}>Edit</button>}</td>
                  </tr>
                ),
              )}
              {p.blocks.length === 0 && <tr><td colSpan={4} className="muted">No blocks yet.</td></tr>}
            </tbody>
          </table>
        </div>
        {s.isAdmin && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const v = formValues(form);
              blocks.run(async () => {
                await call(api.v1.properties({ id }).blocks.post({ name: v.name ?? "", genderRestriction: v.genderRestriction as Gender }));
                form.reset();
                res.reload();
                return "Block added.";
              });
            }}
          >
            <input className="input" name="name" placeholder="New block name" required style={{ width: 200 }} />
            <select className="input" name="genderRestriction" style={{ width: "auto" }}>
              <option>mixed</option><option>female</option><option>male</option>
            </select>
            <button className="btn primary sm" disabled={blocks.busy}>Add block</button>
          </form>
        )}
        <ErrorBox error={blocks.error} />
        <Done message={blocks.done} />
      </section>

      {s.isAdmin && (
        <section className="card stack">
          <h2 style={{ fontSize: 20 }}>Head leases {p.ownershipType !== "leased" && <span className="badge">only for leased properties</span>}</h2>
          <ErrorBox error={leases.error} />
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Landlord</th><th>Contact</th><th>From</th><th>To</th><th>Rent / month</th><th>Document</th></tr></thead>
              <tbody>
                {leases.data?.data.map((l) => (
                  <tr key={l.id}>
                    <td>{l.landlordName}</td><td>{l.landlordContact || "—"}</td><td>{date(l.startDate)}</td><td>{date(l.endDate)}</td><td>{rm(l.monthlyRentSen)}</td>
                    <td>{l.documentUrl ? <a href={l.documentUrl} target="_blank" rel="noreferrer">Open</a> : "—"}</td>
                  </tr>
                ))}
                {leases.data?.data.length === 0 && <tr><td colSpan={6} className="muted">No head leases.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const v = formValues(form);
              const file = (form.elements.namedItem("document") as HTMLInputElement).files?.[0];
              lease.run(async () => {
                const documentKey = file ? await uploadFile(file, "lease_document") : null;
                await call(api.v1.properties({ id })["head-leases"].post({
                  landlordName: v.landlordName ?? "",
                  landlordContact: v.landlordContact,
                  startDate: v.startDate ?? "",
                  endDate: v.endDate ?? "",
                  monthlyRentSen: toSen(v.monthlyRent) ?? 0,
                  documentKey,
                }));
                form.reset();
                leases.reload();
                return "Head lease recorded.";
              });
            }}
          >
            <div className="form-grid">
              <Field label="Landlord" name="landlordName" required error={lease.error} />
              <Field label="Contact" name="landlordContact" error={lease.error} />
              <Field label="Start" name="startDate" type="date" required error={lease.error} />
              <Field label="End" name="endDate" type="date" required error={lease.error} />
              <Field label="Rent per month (RM)" name="monthlyRent" type="number" step="0.01" min="0" required error={lease.error} />
              <Field label="Agreement (PDF or image)" name="document" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
            </div>
            <ErrorBox error={lease.error} />
            <Done message={lease.done} />
            <div><button className="btn primary sm" disabled={lease.busy}>Add head lease</button></div>
          </form>
        </section>
      )}

      {s.isAdmin ? (
        <MediaManager ownerType="property" ownerId={p.id} media={p.media} onChange={res.reload} />
      ) : null}
    </>
  );
}
