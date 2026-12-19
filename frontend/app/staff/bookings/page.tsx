"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Done, ErrorBox, Field, Loading, Pager, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STATUSES = ["", "pending_payment", "confirmed", "checked_in", "checked_out", "cancelled"] as const;
type Status = Exclude<(typeof STATUSES)[number], "">;

/** The selected booking and what can be done to it next. */
function Detail({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const s = useSession();
  const one = useApi(() => api.v1.bookings({ id }).get(), [id]);
  const [reason, setReason] = useState("");
  const act = useAction();
  const b = one.data?.data;

  const step = (msg: string, fn: () => Promise<unknown>) =>
    act.run(async () => {
      await fn();
      one.reload();
      onChanged();
      return msg;
    });

  return (
    <aside className="card stack" style={{ position: "sticky", top: 90 }}>
      <div className="row between"><strong>Booking</strong><button className="btn sm" onClick={onClose}>Close</button></div>
      <ErrorBox error={one.error} />
      {one.loading && !b && <Loading />}
      {b && (
        <>
          <div className="stack" style={{ ["--gap" as string]: "2px" }}>
            <div className="row between">
              <strong style={{ fontSize: 18 }}>{b.student.name}</strong>
              <StatusBadge value={b.status} />
            </div>
            <span className="small muted">{b.student.email} · {b.student.matricNumber ?? "no profile"}</span>
          </div>
          <dl className="stack small" style={{ ["--gap" as string]: "6px", margin: 0 }}>
            <div><dt className="muted">Room</dt><dd style={{ margin: 0 }}>{b.room.number} · {b.room.block.name} · {b.room.property.name} ({b.room.roomType.name})</dd></div>
            <div><dt className="muted">Tenancy</dt><dd style={{ margin: 0 }}>{b.window.name}: {date(b.startDate)} to {date(b.endDate)}</dd></div>
            <div><dt className="muted">History</dt><dd style={{ margin: 0 }}>
              Booked {dateTime(b.createdAt)}
              {b.confirmedAt && <> · confirmed {dateTime(b.confirmedAt)}</>}
              {b.checkedInAt && <> · checked in {dateTime(b.checkedInAt)}</>}
              {b.checkedOutAt && <> · checked out {dateTime(b.checkedOutAt)}</>}
              {b.cancelledAt && <> · cancelled {dateTime(b.cancelledAt)}: {b.cancelReason}</>}
            </dd></div>
          </dl>
          <ErrorBox error={act.error} />
          <Done message={act.done} />

          <div className="row" style={{ ["--gap" as string]: "8px" }}>
            {b.status === "pending_payment" && s.isAdmin && (
              <button className="btn primary sm" disabled={act.busy} onClick={() => step("Confirmed. The student has been told.", () => call(api.v1.bookings({ id }).confirm.post()))}>
                Confirm (paid at the office)
              </button>
            )}
            {b.status === "confirmed" && (
              <button className="btn primary sm" disabled={act.busy} onClick={() => step("Checked in.", () => call(api.v1.bookings({ id })["check-in"].post()))}>Check in</button>
            )}
            {b.status === "checked_in" && (
              <button className="btn primary sm" disabled={act.busy} onClick={() => step("Checked out.", () => call(api.v1.bookings({ id })["check-out"].post()))}>Check out</button>
            )}
          </div>

          {(b.status === "pending_payment" || b.status === "confirmed") && s.isAdmin && (
            <div className="stack" style={{ ["--gap" as string]: "8px" }}>
              <Field label="Reason for cancelling" hint="Shown to the student. The bed is free again at once.">
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div>
                <button className="btn danger sm" disabled={act.busy || !reason.trim()} onClick={() => {
                  if (confirm("Cancel this booking?")) step("Booking cancelled. The student has been told.", () => call(api.v1.bookings({ id }).cancel.post({ reason })));
                }}>Cancel booking</button>
              </div>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

function Bookings() {
  const params = useSearchParams();
  const [status, setStatus] = useState<"" | Status>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | undefined>(params.get("id") ?? undefined);
  const list = useApi(
    () => api.v1.bookings.get({ query: { status: status || undefined, q: q || undefined, page, pageSize: 20 } }),
    [status, q, page],
  );

  return (
    <>
      <div className="row between">
        <div className="stack" style={{ ["--gap" as string]: "4px" }}>
          <h1 className="section-title">Bookings</h1>
          <span className="small muted">Property managers see their own properties only.</span>
        </div>
        <input className="input" style={{ width: 260 }} placeholder="Search student or room number" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
      </div>
      <div className="row" style={{ ["--gap" as string]: "8px" }}>
        {STATUSES.map((v) => (
          <button key={v} className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>
            {v === "" ? "All" : v.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      <ErrorBox error={list.error} />
      <div style={{ display: "grid", gridTemplateColumns: selected ? "minmax(0, 1fr) 380px" : "1fr", gap: 20, alignItems: "start" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Student</th><th>Room</th><th>Property</th><th>Tenancy</th><th>Status</th></tr></thead>
              <tbody>
                {list.data?.data.map((b) => (
                  <tr key={b.id} className={`clickable ${selected === b.id ? "selected" : ""}`} onClick={() => setSelected(b.id)}>
                    <td>{b.student.name}<div className="small muted">{b.student.matricNumber ?? b.student.email}</div></td>
                    <td>{b.room.number}<div className="small muted">{b.room.roomType.name}</div></td>
                    <td>{b.room.property.name}</td>
                    <td className="small">{date(b.startDate)} to {date(b.endDate)}</td>
                    <td><StatusBadge value={b.status} /></td>
                  </tr>
                ))}
                {!list.loading && list.data?.data.length === 0 && <tr><td colSpan={5} className="muted">No bookings here.</td></tr>}
              </tbody>
            </table>
          </div>
          {list.loading && <Loading />}
          <Pager page={list.data?.page} onPage={setPage} />
        </div>
        {selected && <Detail key={selected} id={selected} onChanged={list.reload} onClose={() => setSelected(undefined)} />}
      </div>
    </>
  );
}

export default function BookingsPage() {
  return (
    <Suspense>
      <Bookings />
    </Suspense>
  );
}
