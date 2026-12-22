"use client";
import Link from "next/link";
import { useState } from "react";
import { InvoicePanel } from "@/components/invoice-panel";
import { ErrorBox, Loading, Pager, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { date, invoiceName, isOverdue, rm } from "@/lib/format";
import { useApi } from "@/lib/use-api";

const VIEWS = [
  ["", "All"],
  ["overdue", "Overdue"],
  ["unpaid", "Unpaid"],
  ["partially_paid", "Partially paid"],
  ["paid", "Paid"],
  ["void", "Void"],
] as const;
type View = (typeof VIEWS)[number][0];

const KINDS = [["", "Everything"], ["rent", "Rent"], ["booking", "Deposits and fees"]] as const;

export default function InvoicesPage() {
  const [view, setView] = useState<View>("");
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ id: string; bookingId: string; student: string }>();
  const list = useApi(
    () =>
      api.v1.invoices.get({
        query: {
          status: view && view !== "overdue" ? view : undefined,
          overdue: view === "overdue" ? true : undefined,
          kind: kind || undefined,
          q: q || undefined,
          // Who has owed longest comes first
          sort: view === "overdue" || view === "unpaid" || view === "partially_paid" ? "dueOn" : undefined,
          page,
          pageSize: 20,
        },
      }),
    [view, kind, q, page],
  );

  return (
    <>
      <div className="row between">
        <div className="stack" style={{ ["--gap" as string]: "4px" }}>
          <h1 className="section-title">Invoices</h1>
          <span className="small muted">Deposits, fees and rent. Property managers see their own properties only.</span>
        </div>
        <input className="input fixed" style={{ ["--w" as string]: "260px" }} aria-label="Search student or invoice number" placeholder="Search student or invoice number" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
      </div>
      <div className="row between">
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          {VIEWS.map(([v, text]) => <button key={v} className="chip" aria-pressed={view === v} onClick={() => { setView(v); setPage(1); }}>{text}</button>)}
        </div>
        <select className="input fixed" style={{ ["--w" as string]: "190px" }} aria-label="Kind of invoice" value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setPage(1); }}>
          {KINDS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      </div>
      <ErrorBox error={list.error} />
      <div className={selected ? "split drawer-split" : undefined} style={{ ["--aside" as string]: "380px" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Student</th><th>For</th><th>Due</th><th>Left to pay</th><th>Status</th></tr></thead>
              <tbody>
                {list.data?.data.map((i) => (
                  <tr key={i.id} className={`clickable ${selected?.id === i.id ? "selected" : ""}`} onClick={() => setSelected({ id: i.id, bookingId: i.booking.id, student: i.student.name })}>
                    <td>{i.student.name}<div className="small muted">{i.room.number} · {i.room.property.name}</div></td>
                    <td data-label="For">{invoiceName(i)}<div className="small muted">{i.number}</div></td>
                    <td data-label="Due" className="small">{date(i.dueOn)}</td>
                    <td data-label="Left to pay">{rm(i.balanceSen)}<div className="small muted">of {rm(i.totalSen)}</div></td>
                    <td data-label="Status"><StatusBadge value={isOverdue(i) ? "overdue" : i.status} /></td>
                  </tr>
                ))}
                {!list.loading && list.data?.data.length === 0 && <tr><td colSpan={5} className="muted">No invoices here.</td></tr>}
              </tbody>
            </table>
          </div>
          {list.loading && <Loading />}
          <Pager page={list.data?.page} onPage={setPage} />
        </div>
        {selected && (
          <aside className="card stack pin drawer">
            <div className="row between"><strong>{selected.student}</strong><button className="btn sm" onClick={() => setSelected(undefined)}>Close</button></div>
            <InvoicePanel key={selected.id} id={selected.id} onChanged={list.reload} />
            <Link className="small" href={`/staff/bookings?id=${selected.bookingId}`}>Open the booking</Link>
          </aside>
        )}
      </div>
    </>
  );
}
