"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PropertyFields, propertyBody } from "@/components/property-form";
import { ErrorBox, Loading, Pager, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

export default function PropertiesPage() {
  const s = useSession();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const list = useApi(() => api.v1.properties.get({ query: { page, pageSize: 20, q: q || undefined, sort: "name" } }), [page, q]);
  const create = useAction();

  return (
    <>
      <div className="row between">
        <h1 className="section-title">Properties</h1>
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          <input className="input fixed" style={{ ["--w" as string]: "240px" }} placeholder="Search" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
          {s.isAdmin && <button className="btn primary" onClick={() => setCreating(!creating)}>{creating ? "Cancel" : "New property"}</button>}
        </div>
      </div>
      {!s.isAdmin && <p className="small muted">Property managers see the properties they run; only university admins create or edit.</p>}

      {creating && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const body = propertyBody(e.currentTarget);
            create.run(async () => {
              const { data } = await call(api.v1.properties.post(body));
              router.push(`/staff/properties/${data.id}`);
            });
          }}
        >
          <h2 style={{ fontSize: 20 }}>New property</h2>
          <PropertyFields error={create.error} />
          <ErrorBox error={create.error} />
          <div><button className="btn primary" disabled={create.busy}>Create</button></div>
        </form>
      )}

      <ErrorBox error={list.error} />
      <div className="table-box">
        <table className="t">
          <thead><tr><th>Name</th><th>Campus</th><th>Ownership</th><th>Manager</th><th>Status</th></tr></thead>
          <tbody>
            {list.data?.data.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => router.push(`/staff/properties/${p.id}`)}>
                <td><Link href={`/staff/properties/${p.id}`}>{p.name}</Link><div className="small muted">{p.address}</div></td>
                <td data-label="Campus">{p.campus ?? "—"}</td>
                <td data-label="Ownership">{p.ownershipType}</td>
                <td data-label="Manager">{(p.manager as { name?: string } | null)?.name ?? "—"}</td>
                <td data-label="Status"><StatusBadge value={p.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.loading && <Loading />}
      <Pager page={list.data?.page} onPage={setPage} />
    </>
  );
}
