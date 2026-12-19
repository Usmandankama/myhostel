"use client";
import { useState } from "react";
import { ErrorBox, Loading, Pager } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<{ entityType?: string; action?: string; from?: string; to?: string }>({});
  const list = useApi(
    () => api.v1["audit-log"].get({ query: {
      page,
      pageSize: 25,
      entityType: filters.entityType || undefined,
      action: filters.action || undefined,
      from: filters.from ? new Date(`${filters.from}T00:00:00`).toISOString() : undefined,
      to: filters.to ? new Date(`${filters.to}T23:59:59`).toISOString() : undefined,
    } }),
    [page, filters],
  );

  return (
    <>
      <h1 className="section-title">Audit log</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setFilters({ entityType: String(f.get("entityType")), action: String(f.get("action")), from: String(f.get("from")), to: String(f.get("to")) });
          setPage(1);
        }}
      >
        <input className="input" style={{ width: 160 }} name="entityType" placeholder="Entity, e.g. room" />
        <input className="input" style={{ width: 200 }} name="action" placeholder="Action, e.g. room.update" />
        <input className="input" style={{ width: 160 }} name="from" type="date" aria-label="From" />
        <input className="input" style={{ width: 160 }} name="to" type="date" aria-label="To" />
        <button className="btn sm">Filter</button>
      </form>
      <ErrorBox error={list.error} />
      <div className="table-box">
        <table className="t">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Changes</th><th>From</th></tr></thead>
          <tbody>
            {list.data?.data.map((a) => (
              <tr key={a.id}>
                <td className="small" style={{ whiteSpace: "nowrap" }}>{dateTime(a.createdAt)}</td>
                <td>{(a.actor as { name?: string } | null)?.name ?? "system"}</td>
                <td><code>{a.action}</code></td>
                <td className="small">{a.entityType}<div className="mono muted">{a.entityId?.slice(0, 8)}</div></td>
                <td>
                  <details>
                    <summary className="small">{Object.keys(a.changes ?? {}).length} field(s)</summary>
                    <pre className="json">{JSON.stringify(a.changes, null, 2)}</pre>
                  </details>
                </td>
                <td className="small muted">{a.ip ?? "—"}<div title={a.userAgent ?? ""} style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.userAgent}</div></td>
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
