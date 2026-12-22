"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Done, ErrorBox, Field, Loading, Pager, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, formValues, isOverdue, label, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STATUSES = ["", "pending_payment", "confirmed", "checked_in", "checked_out", "cancelled"] as const;
type Status = Exclude<(typeof STATUSES)[number], "">;

const METHODS = ["cash", "bank_transfer", "card", "cheque"] as const;

/** What the student owes for a booking, what they've paid, and (for admins) recording a payment. */
function Invoice({ id, onChanged }: { id: string; onChanged: () => void }) {
  const s = useSession();
  const one = useApi(() => api.v1.invoices({ id }).get(), [id]);
  const act = useAction();
  const i = one.data?.data;
  if (!i) return one.error ? <ErrorBox error={one.error} /> : <Loading />;

  const save = (msg: string, fn: () => Promise<unknown>) =>
    act.run(async () => {
      await fn();
      one.reload();
      onChanged();
      return msg;
    });

  return (
    <section className="stack small" style={{ ["--gap" as string]: "8px", borderTop: "1px solid var(--line-2)", paddingTop: 12 }}>
      <div className="row between"><strong>{i.number}</strong><StatusBadge value={i.status} /></div>
      {i.items.map((x) => <div key={x.kind} className="row between"><span className="muted">{label(x.kind)}</span><span>{rm(x.amountSen)}</span></div>)}
      <div className="row between"><strong>{i.status === "void" ? "Received, to refund" : "Left to pay"}</strong><strong>{rm(i.status === "void" ? i.paidSen : i.balanceSen)}</strong></div>

      {i.balanceSen > 0 && (
        <div className="row between">
          <span className="muted">{isOverdue(i) ? "Was due on" : "Due by"}</span>
          {s.isAdmin ? (
            <form
              key={i.dueOn}
              className="row"
              style={{ ["--gap" as string]: "6px" }}
              onSubmit={(e) => {
                e.preventDefault();
                const { dueOn } = formValues(e.currentTarget);
                if (dueOn && dueOn !== i.dueOn) save("Due date moved. The student has been told.", () => call(api.v1.invoices({ id }).patch({ dueOn })));
              }}
            >
              <input className="input fixed" style={{ ["--w" as string]: "160px" }} type="date" name="dueOn" aria-label="Due date" required defaultValue={i.dueOn} />
              <button className="btn sm" disabled={act.busy}>Move</button>
            </form>
          ) : <span>{date(i.dueOn)}</span>}
        </div>
      )}
      {i.status === "unpaid" && i.booking.status === "pending_payment" && <span className="muted">With nothing paid by then, the booking is cancelled automatically.</span>}
      {i.status === "partially_paid" && i.booking.status === "pending_payment" && <span className="muted">Part paid, so it won't be cancelled automatically.</span>}

      {i.payments.map((p) => (
        <div key={p.id} className="row between">
          <span className={p.voidedAt ? "muted" : undefined}>
            {rm(p.amountSen)} · {label(p.method)} · {date(p.paidOn)}
            {p.reference && <> · {p.reference}</>}
            {p.voidedAt && <> · voided: {p.voidReason}</>}
          </span>
          {!p.voidedAt && s.isAdmin && (
            <button className="btn sm" disabled={act.busy} onClick={() => {
              const reason = prompt("Why are you voiding this payment? The student sees this.")?.trim();
              if (reason) save("Payment voided. The student has been told.", () => call(api.v1.payments({ id: p.id }).void.post({ reason })));
            }}>Void</button>
          )}
        </div>
      ))}

      <ErrorBox error={act.error} />
      <Done message={act.done} />
      {s.isAdmin && i.balanceSen > 0 && (
        <form
          key={i.balanceSen}
          className="stack"
          style={{ ["--gap" as string]: "8px" }}
          onSubmit={(e) => {
            e.preventDefault();
            const v = formValues(e.currentTarget);
            save("Payment recorded. The student has been told.", () =>
              call(api.v1.invoices({ id }).payments.post({
                amountSen: toSen(v.amountSen) ?? 0,
                method: v.method as (typeof METHODS)[number],
                reference: v.reference ?? null,
                paidOn: v.paidOn,
              })),
            );
          }}
        >
          <Field label="Amount received (RM)" name="amountSen" type="number" min={0.01} step="0.01" defaultValue={i.balanceSen / 100} required error={act.error} />
          <Select label="Paid by" name="method" options={METHODS} error={act.error} />
          <Field label="Reference" name="reference" maxLength={100} error={act.error} hint="Receipt, transfer or cheque number" />
          <Field label="Date received" name="paidOn" type="date" error={act.error} hint="Leave empty for today" />
          <div><button className="btn primary sm" disabled={act.busy}>Record payment</button></div>
        </form>
      )}
    </section>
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

          {/* The key reloads it when cancelling voids the invoice */}
          {b.invoice && <Invoice key={`${b.invoice.id}-${b.status === "cancelled"}`} id={b.invoice.id} onChanged={() => { one.reload(); onChanged(); }} />}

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
