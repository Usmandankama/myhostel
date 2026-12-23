"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Done, ErrorBox, Field, Gate, Loading, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, formValues, rm, toSen } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

type Window = NonNullable<Awaited<ReturnType<ReturnType<typeof api.v1["application-windows"]>["get"]>>["data"]>["data"];

/** `2027-01-02T03:04:05Z` → the `datetime-local` value in the browser's timezone. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** The form's values as the API's create/edit body. */
function windowBody(form: HTMLFormElement) {
  const v = formValues(form);
  return {
    name: v.name ?? "",
    opensAt: v.opensAt ? new Date(v.opensAt).toISOString() : "",
    closesAt: v.closesAt ? new Date(v.closesAt).toISOString() : "",
    tenancyStart: v.tenancyStart ?? "",
    tenancyEnd: v.tenancyEnd ?? "",
    offerExpiryHours: Number(v.offerExpiryHours ?? 72),
    paymentDueDays: Number(v.paymentDueDays ?? 7),
    depositSen: toSen(v.deposit) ?? 0,
    reservationFeeSen: toSen(v.reservationFee) ?? 0,
  };
}

function WindowForm({ initial, busy, error, onSubmit, submitLabel }: {
  initial?: Window;
  busy: boolean;
  error: ReturnType<typeof useAction>["error"];
  onSubmit: (body: ReturnType<typeof windowBody>) => void;
  submitLabel: string;
}) {
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(windowBody(e.currentTarget)); }}>
      <div className="form-grid">
        <Field label="Name" name="name" required placeholder="Semester 1 2027/28" defaultValue={initial?.name} error={error} />
        <Field label="Applications open" name="opensAt" type="datetime-local" required defaultValue={initial && toLocalInput(initial.opensAt)} error={error} />
        <Field label="Applications close" name="closesAt" type="datetime-local" required defaultValue={initial && toLocalInput(initial.closesAt)} error={error} />
        <Field label="Tenancy starts" name="tenancyStart" type="date" required defaultValue={initial?.tenancyStart} error={error} />
        <Field label="Tenancy ends" name="tenancyEnd" type="date" required defaultValue={initial?.tenancyEnd} error={error} />
        <Field label="Hours to accept an offer" name="offerExpiryHours" type="number" min={1} max={720} defaultValue={initial?.offerExpiryHours ?? 72} error={error} />
        <Field label="Days to pay after accepting" name="paymentDueDays" type="number" min={1} max={90} defaultValue={initial?.paymentDueDays ?? 7} error={error} hint="With nothing paid by then, the booking is cancelled" />
        <Field label="Deposit (RM)" name="deposit" type="number" min={0} step="0.01" defaultValue={initial ? initial.depositSen / 100 : 0} error={error} hint={<code>depositSen</code>} />
        <Field label="Reservation fee (RM)" name="reservationFee" type="number" min={0} step="0.01" defaultValue={initial ? initial.reservationFeeSen / 100 : 0} error={error} hint={<code>reservationFeeSen</code>} />
      </div>
      <ErrorBox error={error} />
      <div><button className="btn primary" disabled={busy}>{busy ? "Saving…" : submitLabel}</button></div>
    </form>
  );
}

export default function WindowsPage() {
  const s = useSession();
  const list = useApi(() => api.v1["application-windows"].get({ query: {} }), []);
  const [editing, setEditing] = useState<string | "new">();
  const save = useAction();
  const act = useAction();

  if (!s.isAdmin) return <Gate need="admin" />;
  const windows = list.data?.data ?? [];
  // The form opens above the list, out of sight when Edit was pressed further down
  const editor = useRef<HTMLElement>(null);
  useEffect(() => { editor.current?.scrollIntoView({ block: "nearest" }); }, [editing]);
  const current = windows.find((w) => w.id === editing);

  return (
    <>
      <div className="row between">
        <div className="stack" style={{ ["--gap" as string]: "4px" }}>
          <h1 className="section-title">Application windows</h1>
          <span className="small muted">Each intake students apply in. Open one to let students see it; close it to move submitted applications to review.</span>
        </div>
        <button className="btn primary" onClick={() => setEditing("new")}>New window</button>
      </div>
      <ErrorBox error={list.error ?? act.error} />
      <Done message={act.done ?? save.done} />

      {editing && (
        <section className="card stack" ref={editor}>
          <div className="row between">
            <h2 style={{ fontSize: 20 }}>{editing === "new" ? "New application window" : `Edit ${current?.name}`}</h2>
            <button className="btn sm" onClick={() => setEditing(undefined)}>Close</button>
          </div>
          {editing !== "new" && <span className="small muted">Tenancy dates can't change once a room has been offered in this window.</span>}
          <WindowForm
            key={editing}
            initial={current}
            busy={save.busy}
            error={save.error}
            submitLabel={editing === "new" ? "Create as draft" : "Save changes"}
            onSubmit={(body) => save.run(async () => {
              if (editing === "new") await call(api.v1["application-windows"].post(body));
              else await call(api.v1["application-windows"]({ id: editing }).patch(body));
              setEditing(undefined);
              list.reload();
              return editing === "new" ? "Window created as a draft. Open it when students may apply." : "Window saved.";
            })}
          />
        </section>
      )}

      {list.loading && <Loading />}
      <div className="table-box">
        <table className="t">
          <thead><tr><th>Name</th><th>Applications</th><th>Tenancy</th><th>Deposit · fee</th><th>To accept · to pay</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {windows.map((w) => (
              <tr key={w.id}>
                <td><strong>{w.name}</strong>{w.acceptingApplications && <div className="small muted">taking applications</div>}</td>
                <td data-label="Applications" className="small">{dateTime(w.opensAt)} to<br />{dateTime(w.closesAt)}</td>
                <td data-label="Tenancy" className="small">{date(w.tenancyStart)} to<br />{date(w.tenancyEnd)}</td>
                <td data-label="Deposit · fee" className="small">{rm(w.depositSen)} · {rm(w.reservationFeeSen)}</td>
                <td data-label="To accept · to pay" className="small">{w.offerExpiryHours} h · {w.paymentDueDays} d</td>
                <td data-label="Status"><StatusBadge value={w.status} /></td>
                <td>
                  <div className="row" style={{ ["--gap" as string]: "6px", flexWrap: "nowrap" }}>
                    <button className="btn sm" onClick={() => setEditing(w.id)}>Edit</button>
                    {w.status !== "open" ? (
                      <button className="btn sm" disabled={act.busy} onClick={() => act.run(async () => {
                        await call(api.v1["application-windows"]({ id: w.id }).open.post());
                        list.reload();
                        return `${w.name} is open to students.`;
                      })}>Open</button>
                    ) : (
                      <button className="btn sm" disabled={act.busy} onClick={() => {
                        if (!confirm(`Close ${w.name}? Students can't apply or submit any more, and submitted applications move to review.`)) return;
                        act.run(async () => {
                          await call(api.v1["application-windows"]({ id: w.id }).close.post());
                          list.reload();
                          return `${w.name} is closed.`;
                        });
                      }}>Close</button>
                    )}
                    <Link className="btn sm" href={`/staff/applications?windowId=${w.id}`}>Applications</Link>
                  </div>
                </td>
              </tr>
            ))}
            {!list.loading && !windows.length && <tr><td colSpan={7} className="muted">No application windows yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
