"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { date, daysUntil, invoiceName, isOverdue, label, rm } from "@/lib/format";
import type { useApi } from "@/lib/use-api";
import { ErrorBox, Loading } from "./ui";

export const myInvoices = () => api.v1.invoices.mine.get();
type Invoices = ReturnType<typeof useApi<Awaited<ReturnType<typeof myInvoices>>>>;
type Invoice = NonNullable<Invoices["data"]>["data"][number];

/** A bill this close to its due date shows as due rather than upcoming. */
const DUE_SOON_DAYS = 7;

function billStatus(i: Invoice): [text: string, tone: string] {
  if (i.status === "paid") return ["Paid", "ok"];
  if (isOverdue(i)) return ["Overdue", "bad"];
  if (i.status === "partially_paid") return ["Part paid", "warn"];
  return daysUntil(i.dueOn) <= DUE_SOON_DAYS ? ["Due", "accent"] : ["Upcoming", ""];
}

/** Money received, and money the housing office owes back on cancelled bills. */
function Receipts({ invoices }: { invoices: Invoice[] }) {
  const payments = invoices
    .flatMap((i) => i.payments.map((p) => ({ ...p, invoice: i.number })))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const refunds = invoices.filter((i) => i.status === "void" && i.paidSen > 0);

  return (
    <div id="receipts" className="receipts">
      {refunds.map((i) => (
        <div key={i.id}>
          <span><strong>To refund</strong> · {i.number}, cancelled. Ask the housing office about it.</span>
          <strong>{rm(i.paidSen)}</strong>
        </div>
      ))}
      {payments.map((p) => (
        <div key={p.id} className={p.voidedAt ? "muted" : undefined}>
          <span>
            {date(p.paidOn)} · {p.invoice} · {p.method === "test" ? "Test payment" : label(p.method)}{p.reference && ` · ${p.reference}`}
            {p.voidedAt && ` · Taken back${p.voidReason ? `: ${p.voidReason}` : ""}`}
          </span>
          {p.voidedAt ? <s>{rm(p.amountSen)}</s> : <strong>{rm(p.amountSen)}</strong>}
        </div>
      ))}
      {!payments.length && !refunds.length && <p className="muted">No payments recorded yet.</p>}
    </div>
  );
}

/** Rent bills are sent a week before the first day they cover. */
function nextBillOn(firstDay: string) {
  const day = new Date(`${firstDay}T00:00:00`);
  day.setDate(day.getDate() - 7);
  return day <= new Date() ? "soon" : `on ${date(day.toLocaleDateString("en-CA"))}`;
}

/** What the student owes and has paid. `nextRentOn` is the first day of rent not billed for yet. */
export function Bills({ invoices, nextRentOn }: { invoices: Invoices; nextRentOn?: string | null }) {
  const [receipts, setReceipts] = useState(false);
  const all = invoices.data?.data ?? [];
  const open = all.filter((i) => i.balanceSen > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.number.localeCompare(b.number));
  const paid = all.filter((i) => i.status === "paid").sort((a, b) => b.dueOn.localeCompare(a.dueOn));
  const bills = [...open, ...paid];

  return (
    <section id="bills" className="card stack">
      <div className="row between">
        <h2>Bills</h2>
        {all.length > 0 && (
          <button className="link-btn" aria-expanded={receipts} aria-controls="receipts" onClick={() => setReceipts(!receipts)}>
            {receipts ? "Hide receipts and refunds" : "Receipts and refunds"}
          </button>
        )}
      </div>
      <ErrorBox error={invoices.error} />
      {invoices.loading && !invoices.data && <Loading />}
      {invoices.data && !bills.length && <p className="muted small">No bills yet. Your first one appears here once you accept a room.</p>}
      {bills.length > 0 && (
        <table className="bills">
          <thead>
            <tr><th scope="col">Invoice</th><th scope="col">For</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col" className="end">Amount</th></tr>
          </thead>
          <tbody>
            {bills.map((i) => {
              const [text, tone] = billStatus(i);
              return (
                <tr key={i.id}>
                  <th scope="row">{i.number}</th>
                  <td className="for">{invoiceName(i)}</td>
                  <td className="due">{date(i.dueOn)}</td>
                  <td className="status"><span className={`badge ${tone}`}>{text}</span></td>
                  <td className="end">
                    <strong>{rm(i.totalSen)}</strong>
                    {i.status === "partially_paid" && <span className="muted">{rm(i.balanceSen)} left</span>}
                    {i.balanceSen > 0 && <Link href={`/pay/${i.id}`} aria-label={`Pay ${i.number}`}>Pay now</Link>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {nextRentOn && <p className="muted small">Your next rent bill comes {nextBillOn(nextRentOn)}.</p>}
      {receipts && <Receipts invoices={all} />}
    </section>
  );
}
