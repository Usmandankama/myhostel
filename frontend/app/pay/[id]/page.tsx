"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ErrorBox, Gate, Loading } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, invoiceName, isOverdue, label, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

// A stand-in for a payment gateway's checkout: choose how to pay, wait a moment, done. It never asks
// for card or bank details, and the API marks the payment as a test.

const WAYS = [
  ["fpx", "Online banking (FPX)"],
  ["card", "Debit or credit card"],
  ["ewallet", "E-wallet"],
] as const;

export default function PayPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const isStudent = s.role === "student";
  const one = useApi(() => (isStudent ? api.v1.invoices({ id }).get() : null), [isStudent, id]);
  const act = useAction();
  const [paid, setPaid] = useState<{ amountSen: number; reference: string | null }>();

  if (s.loading) return <main className="wrap page"><Loading /></main>;
  if (!isStudent) return <main className="wrap page"><Gate need={s.user ? "student" : "signin"} /></main>;
  const i = one.data?.data;
  if (!i) return <main className="wrap page"><div className="pay">{one.error ? <ErrorBox error={one.error} /> : <Loading />}</div></main>;

  const pay = () =>
    act.run(async () => {
      // As long as a real one might take
      await new Promise((done) => setTimeout(done, 1500));
      const { data } = await call(api.v1.invoices({ id })["test-payment"].post());
      const last = data.payments.at(-1)!;
      setPaid({ amountSen: last.amountSen, reference: last.reference });
      one.reload();
    });

  if (paid) {
    return (
      <main className="wrap page">
        <section className="card stack pay" style={{ ["--gap" as string]: "18px" }} role="status">
          <span className="pay-tick" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <h1 style={{ fontSize: 30 }}>Payment successful</h1>
          <p>
            {rm(paid.amountSen)} paid: {invoiceName(i)}.
            {i.kind === "booking" && <> Room {i.room.number} at {i.room.property.name} is yours.</>}
          </p>
          <span className="small muted">Test payment, no real money moved · {paid.reference} · {i.number}</span>
          <div><Link className="btn primary" href="/my-stay">Manage my place</Link></div>
        </section>
      </main>
    );
  }

  return (
    <main className="wrap page">
      <section className="card stack pay" style={{ ["--gap" as string]: "18px" }}>
        <div className="stack" style={{ ["--gap" as string]: "6px" }}>
          <h1 style={{ fontSize: 30 }}>{i.balanceSen ? `Pay ${rm(i.balanceSen)}` : i.status === "void" ? "Nothing to pay" : "Already paid"}</h1>
          <span className="muted">{invoiceName(i)} · room {i.room.number}, {i.room.property.name}</span>
        </div>
        <div className="stack small" style={{ ["--gap" as string]: "8px" }}>
          {i.items.map((x) => <div key={x.kind} className="row between"><span className="muted">{label(x.kind)}</span><span>{rm(x.amountSen)}</span></div>)}
          {i.paidSen > 0 && <div className="row between"><span className="muted">Already paid</span><span>{rm(i.paidSen)}</span></div>}
          {i.balanceSen > 0 && <div className="row between"><span className="muted">{isOverdue(i) ? "Was due" : "Due"}</span><span>{date(i.dueOn)}</span></div>}
          <div className="row between"><span className="muted">Invoice</span><span>{i.number}</span></div>
        </div>

        {i.canPayOnline ? (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); pay(); }}>
            <div className="alert info">This is a test payment. It always succeeds and no real money moves.</div>
            <fieldset className="stack" disabled={act.busy} style={{ border: 0, padding: 0, margin: 0, ["--gap" as string]: "10px" }}>
              <legend style={{ fontWeight: 600, padding: 0, marginBottom: 10 }}>How would you like to pay?</legend>
              {WAYS.map(([value, text], n) => (
                <label key={value} className="pay-option"><input type="radio" name="way" value={value} defaultChecked={n === 0} /> {text}</label>
              ))}
            </fieldset>
            <ErrorBox error={act.error} />
            <button className="btn primary" disabled={act.busy} aria-live="polite">{act.busy ? "Processing payment…" : `Pay ${rm(i.balanceSen)}`}</button>
            <Link className="small" href="/my-stay">Not now</Link>
          </form>
        ) : (
          <>
            {i.balanceSen > 0 && <p>Pay at the housing office. Online payment isn't available yet.</p>}
            <div><Link className="btn primary" href="/my-stay">Go to My stay</Link></div>
          </>
        )}
      </section>
    </main>
  );
}
