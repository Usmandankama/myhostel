"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { InvoicePanel } from "@/components/invoice-panel";
import { Done, ErrorBox, Field, Loading, Pager, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, invoiceName, isOverdue, perPeriod, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STATUSES = ["", "pending_payment", "confirmed", "checked_in", "checked_out", "cancelled"] as const;
type Status = Exclude<(typeof STATUSES)[number], "">;

/** A booking's invoices, oldest first. The first one with money left to pay starts open. */
function Invoices({ bookingId, onChanged }: { bookingId: string; onChanged: () => void }) {
  const list = useApi(() => api.v1.invoices.get({ query: { bookingId, pageSize: 100, sort: "number" } }), [bookingId]);
  const [picked, setPicked] = useState<string | null>();
  const invoices = list.data?.data ?? [];
  const open = picked === undefined ? (invoices.find((i) => i.balanceSen > 0) ?? invoices[0])?.id : picked;
  return (
    <div className="stack" style={{ ["--gap" as string]: "10px" }}>
      <ErrorBox error={list.error} />
      {invoices.map((i) =>
        i.id === open ? (
          <InvoicePanel key={i.id} id={i.id} onChanged={() => { setPicked(i.id); list.reload(); onChanged(); }} />
        ) : (
          <button key={i.id} type="button" className="line-btn small" onClick={() => setPicked(i.id)}>
            <span>{invoiceName(i)}<span className="muted"> · {rm(i.totalSen)}</span></span>
            <StatusBadge value={isOverdue(i) ? "overdue" : i.status} />
          </button>
        ),
      )}
    </div>
  );
}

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
    <aside className="card stack pin drawer">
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
            <div><dt className="muted">Rent</dt><dd style={{ margin: 0 }}>{rm(b.rentSen)} {perPeriod(b.rentPeriod)}{b.nextRentOn && <> · next billed for {date(b.nextRentOn)} onwards</>}</dd></div>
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
            {b.status === "confirmed" && (
              <button className="btn primary sm" disabled={act.busy} onClick={() => step("Checked in.", () => call(api.v1.bookings({ id })["check-in"].post()))}>Check in</button>
            )}
            {b.status === "checked_in" && (
              <button className="btn primary sm" disabled={act.busy} onClick={() => step("Checked out.", () => call(api.v1.bookings({ id })["check-out"].post()))}>Check out</button>
            )}
          </div>

          {/* The key reloads them when cancelling or checking out voids some */}
          <Invoices key={b.status} bookingId={id} onChanged={() => { one.reload(); onChanged(); }} />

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
        <input className="input fixed" style={{ ["--w" as string]: "260px" }} placeholder="Search student or room number" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
      </div>
      <div className="row" style={{ ["--gap" as string]: "8px" }}>
        {STATUSES.map((v) => (
          <button key={v} className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>
            {v === "" ? "All" : v.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      <ErrorBox error={list.error} />
      <div className={selected ? "split drawer-split" : undefined} style={{ ["--aside" as string]: "380px" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Student</th><th>Room</th><th>Property</th><th>Tenancy</th><th>Status</th></tr></thead>
              <tbody>
                {list.data?.data.map((b) => (
                  <tr key={b.id} className={`clickable ${selected === b.id ? "selected" : ""}`} onClick={() => setSelected(b.id)}>
                    <td>{b.student.name}<div className="small muted">{b.student.matricNumber ?? b.student.email}</div></td>
                    <td data-label="Room">{b.room.number}<div className="small muted">{b.room.roomType.name}</div></td>
                    <td data-label="Property">{b.room.property.name}</td>
                    <td data-label="Tenancy" className="small">{date(b.startDate)} to {date(b.endDate)}</td>
                    <td data-label="Status">
                      <StatusBadge value={b.status} />
                      {b.invoice && isOverdue(b.invoice) && <div className="small" style={{ marginTop: 4 }}>overdue since {date(b.invoice.dueOn)}</div>}
                    </td>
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
