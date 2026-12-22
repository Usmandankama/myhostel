"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { REPAIR_CATEGORIES, RepairHistory, isOpen } from "@/components/repairs";
import { Done, ErrorBox, Field, Loading, Pager, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, formValues, label } from "@/lib/format";
import { useAction, useApi } from "@/lib/use-api";

const VIEWS = [
  ["open", "Open"],
  ["reported", "Reported"],
  ["in_progress", "In progress"],
  ["resolved", "Resolved"],
  ["cancelled", "Cancelled"],
  ["", "All"],
] as const;
type View = (typeof VIEWS)[number][0];

const PRIORITIES = ["low", "normal", "urgent"] as const;

/** One request: what's wrong, where, its history, and the form to update it. */
function RepairPanel({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const one = useApi(() => api.v1.repairs({ id }).get(), [id]);
  const act = useAction();
  const r = one.data?.data;

  return (
    <aside className="card stack pin drawer">
      <div className="row between"><strong>{r?.title ?? "Repair request"}</strong><button className="btn sm" onClick={onClose}>Close</button></div>
      <ErrorBox error={one.error} />
      {!r && one.loading && <Loading />}
      {r && (
        <>
          <div className="row" style={{ ["--gap" as string]: "8px" }}>
            <StatusBadge value={r.status} />
            {r.priority === "urgent" && <StatusBadge value="urgent" />}
            <span className="small muted">{label(r.category)} · reported {dateTime(r.createdAt)}</span>
          </div>
          <div className="stack small" style={{ ["--gap" as string]: "2px" }}>
            <strong>Room {r.room.number}, {r.room.block.name}</strong>
            <span className="muted">{r.room.property.name}</span>
            <span>{r.student.name} · <a href={`mailto:${r.student.email}`}>{r.student.email}</a></span>
          </div>
          {r.description && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{r.description}</p>}
          <RepairHistory repair={r} />

          {r.status === "cancelled" ? <p className="small muted">The student cancelled this request.</p> : (
            <form
              key={r.updatedAt + r.updates.length}
              className="stack"
              style={{ borderTop: "1px solid var(--line-2)", paddingTop: 16 }}
              onSubmit={(e) => {
                e.preventDefault();
                const v = formValues(e.currentTarget);
                act.run(async () => {
                  await call(api.v1.repairs({ id }).updates.post({
                    note: v.note,
                    status: v.status as "in_progress" | "resolved" | undefined,
                    priority: v.priority as (typeof PRIORITIES)[number],
                    postedAs: v.postedAs,
                  }));
                  one.reload();
                  onChanged();
                  return v.note || v.status ? "Updated. The student has been told." : "Priority changed.";
                });
              }}
            >
              <Field label="Update for the student" name="note" error={act.error}>
                <textarea name="note" maxLength={2000} placeholder="Part ordered. Will replace on 20 Dec between 10am and 12pm." />
              </Field>
              <Select
                label="Status"
                name="status"
                empty={`Keep as ${label(r.status).toLowerCase()}`}
                options={[
                  ...(r.status !== "in_progress" ? [{ value: "in_progress", label: r.status === "resolved" ? "Reopen" : "In progress" }] : []),
                  ...(isOpen(r) ? [{ value: "resolved", label: "Resolved" }] : []),
                ]}
                error={act.error}
              />
              <Select label="Priority" name="priority" options={PRIORITIES} defaultValue={r.priority} error={act.error} />
              <Field label="From" name="postedAs" maxLength={50} placeholder="Housing office" hint="Who the student sees it's from, such as Technician" error={act.error} />
              <div><button className="btn primary" disabled={act.busy}>Post update</button></div>
            </form>
          )}
          <ErrorBox error={act.error} />
          <Done message={act.done} />
          <Link className="small" href={`/staff/bookings?id=${r.bookingId}`}>Open the booking</Link>
        </>
      )}
    </aside>
  );
}

function StaffRepairs() {
  const params = useSearchParams();
  const [view, setView] = useState<View>("open");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | undefined>(params.get("id") ?? undefined);
  const list = useApi(
    () =>
      api.v1.repairs.get({
        query: {
          open: view === "open" ? true : undefined,
          status: view && view !== "open" ? view : undefined,
          category: (category || undefined) as (typeof REPAIR_CATEGORIES)[number] | undefined,
          q: q || undefined,
          page,
          pageSize: 20,
        },
      }),
    [view, category, q, page],
  );

  return (
    <>
      <div className="row between">
        <div className="stack" style={{ ["--gap" as string]: "4px" }}>
          <h1 className="section-title">Repairs</h1>
          <span className="small muted">Open requests show the most urgent first, then the oldest. Property managers see their own properties only.</span>
        </div>
        <input className="input fixed" style={{ ["--w" as string]: "300px" }} aria-label="Search problem, student or room" placeholder="Search problem, student or room" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
      </div>
      <div className="row between">
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          {VIEWS.map(([v, text]) => <button key={v} className="chip" aria-pressed={view === v} onClick={() => { setView(v); setPage(1); }}>{text}</button>)}
        </div>
        <select className="input fixed" style={{ ["--w" as string]: "190px" }} aria-label="Type of problem" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">Every type</option>
          {REPAIR_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
        </select>
      </div>
      <ErrorBox error={list.error} />
      <div className={selected ? "split drawer-split" : undefined} style={{ ["--aside" as string]: "380px" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Problem</th><th>Room</th><th>Reported</th><th>Status</th></tr></thead>
              <tbody>
                {list.data?.data.map((r) => (
                  <tr key={r.id} className={`clickable ${selected === r.id ? "selected" : ""}`} onClick={() => setSelected(r.id)}>
                    <td>
                      <button className="row-btn" onClick={() => setSelected(r.id)}>{r.title}</button>
                      <div className="small muted">{label(r.category)} · {r.student.name}</div>
                    </td>
                    <td data-label="Room">{r.room.number}<div className="small muted">{r.room.property.name}</div></td>
                    <td data-label="Reported" className="small">{date(r.createdAt)}</td>
                    <td data-label="Status"><span className="row" style={{ ["--gap" as string]: "6px" }}><StatusBadge value={r.status} />{r.priority === "urgent" && isOpen(r) && <StatusBadge value="urgent" />}</span></td>
                  </tr>
                ))}
                {!list.loading && list.data?.data.length === 0 && <tr><td colSpan={4} className="muted">No repair requests here.</td></tr>}
              </tbody>
            </table>
          </div>
          {list.loading && <Loading />}
          <Pager page={list.data?.page} onPage={setPage} />
        </div>
        {selected && <RepairPanel key={selected} id={selected} onChanged={list.reload} onClose={() => setSelected(undefined)} />}
      </div>
    </>
  );
}

export default function StaffRepairsPage() {
  return <Suspense fallback={<Loading />}><StaffRepairs /></Suspense>;
}
