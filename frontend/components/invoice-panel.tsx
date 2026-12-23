"use client";
import { Done, ErrorBox, Field, Loading, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, formValues, invoiceName, isOverdue, label, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const METHODS = ["cash", "bank_transfer", "card", "cheque"] as const;

/** What the student owes on one invoice, what they've paid, and (for admins) recording a payment. */
export function InvoicePanel({ id, onChanged }: { id: string; onChanged: () => void }) {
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
      <div className="row between"><strong>{invoiceName(i)}</strong><StatusBadge value={isOverdue(i) ? "overdue" : i.status} /></div>
      <span className="muted">{i.number}</span>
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
      {i.kind === "booking" && i.status === "unpaid" && i.booking.status === "pending_payment" && <span className="muted">With nothing paid by then, the booking is cancelled automatically.</span>}
      {i.kind === "booking" && i.status === "partially_paid" && i.booking.status === "pending_payment" && <span className="muted">Part paid, so it won't be cancelled automatically.</span>}

      {i.payments.map((p) => (
        <div key={p.id} className="row between">
          <span className={p.voidedAt ? "muted" : undefined}>
            {rm(p.amountSen)} · {p.method === "test" ? "Test payment, no real money" : label(p.method)} · {date(p.paidOn)}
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
