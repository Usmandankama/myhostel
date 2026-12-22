"use client";
import { useState } from "react";
import { api, call } from "@/lib/api";
import { date, formValues, label } from "@/lib/format";
import { useAction, useApi } from "@/lib/use-api";
import { Done, ErrorBox, Field, Loading, Select, StatusBadge } from "./ui";

export type Repair = NonNullable<Awaited<ReturnType<typeof api.v1.repairs.mine.get>>["data"]>["data"][number];

export const REPAIR_CATEGORIES = ["electrical", "plumbing", "furniture", "appliance", "door_or_window", "internet", "pests", "other"] as const satisfies readonly Repair["category"][];

export const isOpen = (r: Repair) => r.status === "reported" || r.status === "in_progress";

/** What an update says when its writer left no note. */
const STATUS_NOTE: Record<Repair["status"], string> = {
  reported: "Reported.",
  in_progress: "Work has started.",
  resolved: "The repair is done.",
  cancelled: "Request cancelled.",
};

/** A repair's updates, newest first. Staff also see who wrote each one. */
export function RepairHistory({ repair }: { repair: Repair }) {
  if (!repair.updates.length) return null;
  return (
    <ol className="history">
      {repair.updates.map((u) => (
        <li key={u.id}>
          <span className="muted">
            {date(u.createdAt)} · {u.postedAs}{u.author && ` (${u.author.name})`}{u.note && u.status && ` · ${label(u.status)}`}
          </span>
          <p>{u.note || (u.status && STATUS_NOTE[u.status])}</p>
        </li>
      ))}
    </ol>
  );
}

function RepairItem({ repair: r, busy, onCancel }: { repair: Repair; busy: boolean; onCancel: () => void }) {
  return (
    <article className="repair">
      <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <div className="grow">
          <strong>{r.title}</strong>
          <div className="muted small">{label(r.category)} · {label(r.priority)} priority · reported {date(r.createdAt)}</div>
        </div>
        <StatusBadge value={r.status} />
      </div>
      {r.description && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{r.description}</p>}
      <RepairHistory repair={r} />
      {isOpen(r) && (
        <div>
          <button className="link-btn" disabled={busy} aria-label={`Cancel request: ${r.title}`} onClick={() => { if (confirm("Cancel this repair request?")) onCancel(); }}>Cancel request</button>
        </div>
      )}
    </article>
  );
}

/** The student's repair requests, and the form to report a new one. `canReport` once they've moved in; undefined while that's loading. */
export function Repairs({ canReport }: { canReport: boolean | undefined }) {
  const repairs = useApi(() => api.v1.repairs.mine.get(), []);
  const [reporting, setReporting] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const act = useAction();
  const all = repairs.data?.data ?? [];
  const open = all.filter(isOpen);
  const closed = all.filter((r) => !isOpen(r));

  const cancel = (id: string) =>
    act.run(async () => {
      await call(api.v1.repairs({ id }).cancel.post());
      repairs.reload();
      return "Request cancelled.";
    });

  return (
    <section id="repairs" className="card stack">
      <div className="row between">
        <h2>Repairs</h2>
        {!reporting && (
          <button className="btn" disabled={!canReport} aria-describedby={canReport === false ? "repairs-note" : undefined} onClick={() => { act.setDone(undefined); act.setError(undefined); setReporting(true); }}>
            Report an issue
          </button>
        )}
      </div>

      {reporting && (
        <form
          className="repair-form stack"
          onSubmit={(e) => {
            e.preventDefault();
            const v = formValues(e.currentTarget);
            act.run(async () => {
              await call(api.v1.repairs.post({ title: v.title ?? "", category: v.category as Repair["category"], priority: v.urgent ? "urgent" : "normal", description: v.description }));
              setReporting(false);
              repairs.reload();
              return "Reported. The housing office has been told.";
            });
          }}
        >
          <div className="form-grid">
            <Field label="What's wrong?" name="title" required maxLength={120} placeholder="Ceiling fan not working" error={act.error} autoFocus />
            <Select label="Type of problem" name="category" options={REPAIR_CATEGORIES} error={act.error} />
          </div>
          <Field label="Details" name="description" error={act.error} hint="Optional. Where it is, when it started, and when someone can come in.">
            <textarea name="description" maxLength={2000} />
          </Field>
          <label className="check"><input type="checkbox" name="urgent" value="yes" /> It's urgent: someone could get hurt, or it's causing damage</label>
          <div className="row" style={{ ["--gap" as string]: "10px" }}>
            <button className="btn primary" disabled={act.busy}>{act.busy ? "Sending…" : "Send report"}</button>
            <button type="button" className="btn" onClick={() => { act.setError(undefined); setReporting(false); }}>Cancel</button>
          </div>
        </form>
      )}

      <ErrorBox error={repairs.error ?? act.error} />
      <Done message={act.done} />
      {repairs.loading && !repairs.data && <Loading />}
      {repairs.data && canReport !== undefined && !open.length && !reporting && (
        <p id="repairs-note" className="muted small">
          {canReport ? "Nothing being repaired. Report anything broken in your room and follow it here." : "You can report anything broken in your room here once you've moved in."}
        </p>
      )}
      {[...open, ...(showClosed ? closed : [])].map((r) => <RepairItem key={r.id} repair={r} busy={act.busy} onCancel={() => cancel(r.id)} />)}
      {closed.length > 0 && (
        <div><button className="link-btn" aria-expanded={showClosed} onClick={() => setShowClosed(!showClosed)}>{showClosed ? "Hide past repairs" : `Show past repairs (${closed.length})`}</button></div>
      )}
    </section>
  );
}
