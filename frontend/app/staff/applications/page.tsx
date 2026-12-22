"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Done, ErrorBox, Field, Gate, Loading, Pager, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { dateTime, perPeriod, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STATUSES = ["", "submitted", "under_review", "approved", "rejected", "withdrawn", "draft"] as const;
type Status = Exclude<(typeof STATUSES)[number], "">;

/** The selected application: review it, and offer a room once approved. */
function Detail({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const one = useApi(() => api.v1.applications({ id }).get(), [id]);
  const [allRooms, setAllRooms] = useState(false);
  const a = one.data?.data;
  const canOffer = a?.status === "approved" && !a.offers.some((o) => o.status === "pending" || o.status === "accepted");
  const rooms = useApi(() => (canOffer ? api.v1.applications({ id }).rooms.get({ query: { all: allRooms } }) : null), [id, canOffer, allRooms]);
  const [note, setNote] = useState("");
  const act = useAction();

  const done = (msg: string) => {
    one.reload();
    onChanged();
    setNote("");
    return msg;
  };

  return (
    <aside className="card stack pin drawer">
      <div className="row between"><strong>Application</strong><button className="btn sm" onClick={onClose}>Close</button></div>
      <ErrorBox error={one.error} />
      {one.loading && !a && <Loading />}
      {a && (
        <>
          <div className="stack" style={{ ["--gap" as string]: "2px" }}>
            <div className="row between">
              <strong style={{ fontSize: 18 }}>{a.student.name}</strong>
              <StatusBadge value={a.status} />
            </div>
            <span className="small muted">{a.student.email} · {a.student.matricNumber ?? "no profile"} · {a.student.gender ?? "gender not given"}</span>
            <span className="small">
              {a.student.verified ? <span className="badge ok">enrolment verified</span> : <><span className="badge warn">not verified</span> <Link href="/staff/students">Verify on Students</Link></>}
            </span>
          </div>

          <div className="stack small" style={{ ["--gap" as string]: "4px" }}>
            <span className="muted">{a.window.name} · submitted {dateTime(a.submittedAt)}</span>
            <ol style={{ margin: 0, paddingLeft: 18 }}>
              {a.preferences.map((p) => <li key={p.rank}>{p.property.name} · {p.roomType.name}</li>)}
            </ol>
            {a.reviewNote && <span>Note: {a.reviewNote}{a.reviewer ? ` (${a.reviewer.name}, ${dateTime(a.reviewedAt)})` : ""}</span>}
          </div>

          <ErrorBox error={act.error} />
          <Done message={act.done} />

          {(a.status === "submitted" || a.status === "under_review") && (
            <div className="stack" style={{ ["--gap" as string]: "8px" }}>
              <Field label="Note" hint="Required to reject; shown to the student.">
                <textarea value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="row" style={{ ["--gap" as string]: "8px" }}>
                <button className="btn primary sm" disabled={act.busy} onClick={() => act.run(async () => {
                  await call(api.v1.applications({ id }).approve.post({ note: note || undefined }));
                  return done("Approved. Offer the student a room below.");
                })}>Approve</button>
                <button className="btn danger sm" disabled={act.busy || !note.trim()} onClick={() => act.run(async () => {
                  await call(api.v1.applications({ id }).reject.post({ note }));
                  return done("Rejected. The student has been told.");
                })}>Reject</button>
              </div>
            </div>
          )}

          {canOffer && (
            <div className="stack" style={{ ["--gap" as string]: "8px" }}>
              <div className="row between">
                <strong>Offer a room</strong>
                <label className="check small"><input type="checkbox" checked={allRooms} onChange={(e) => setAllRooms(e.target.checked)} /> Show all rooms</label>
              </div>
              <span className="small muted">Rooms with a free bed for the tenancy, in blocks that take this student. Their choices come first.</span>
              <ErrorBox error={rooms.error} />
              {rooms.loading && <Loading />}
              {rooms.data?.data.length === 0 && <p className="small muted">No room fits{allRooms ? "" : " the student's choices; try all rooms"}.</p>}
              <div className="stack" style={{ ["--gap" as string]: "6px", maxHeight: 320, overflowY: "auto" }}>
                {rooms.data?.data.map((o) => (
                  <div key={o.room.id} className="row between small" style={{ borderTop: "1px solid var(--line-2)", paddingTop: 6 }}>
                    <span>
                      <strong>{o.room.number}</strong> · {o.room.property.name} · {o.room.roomType.name}
                      <br />
                      <span className="muted">
                        {o.freeBeds} bed{o.freeBeds === 1 ? "" : "s"} free · {rm(o.room.priceSen)} {perPeriod(o.room.roomType.billingPeriod)}
                        {o.preferenceRank ? ` · choice ${o.preferenceRank}` : ""}
                      </span>
                    </span>
                    <button className="btn sm" disabled={act.busy} onClick={() => act.run(async () => {
                      await call(api.v1.offers.post({ applicationId: id, roomId: o.room.id }));
                      rooms.reload();
                      return done(`Room ${o.room.number} offered. The student has been told.`);
                    })}>Offer</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {a.offers.length > 0 && (
            <div className="stack small" style={{ ["--gap" as string]: "4px" }}>
              <strong>Offers</strong>
              {a.offers.map((o) => (
                <div key={o.id} className="row between">
                  <span>Room {o.room.number}, {o.room.property.name} · {o.status === "pending" ? `answer by ${dateTime(o.expiresAt)}` : dateTime(o.respondedAt ?? o.createdAt)}</span>
                  <span className="row" style={{ ["--gap" as string]: "6px" }}>
                    <StatusBadge value={o.status} />
                    {o.bookingId && <Link href={`/staff/bookings?id=${o.bookingId}`}>booking</Link>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </aside>
  );
}

function Applications() {
  const params = useSearchParams();
  const s = useSession();
  const windows = useApi(() => api.v1["application-windows"].get({ query: {} }), []);
  const [windowId, setWindowId] = useState(params.get("windowId") ?? "");
  const [status, setStatus] = useState<"" | Status>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const list = useApi(
    () => api.v1.applications.get({ query: { windowId: windowId || undefined, status: status || undefined, q: q || undefined, page, pageSize: 20 } }),
    [windowId, status, q, page],
  );

  if (!s.isAdmin) return <Gate need="admin" />;

  return (
    <>
      <div className="row between">
        <h1 className="section-title">Applications</h1>
        <input className="input fixed" style={{ ["--w" as string]: "240px" }} placeholder="Search name, email, matric" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
      </div>
      <div className="row" style={{ ["--gap" as string]: "8px" }}>
        <div className="fixed" style={{ ["--w" as string]: "240px" }}>
          <Select label="Window" name="windowId" value={windowId} onChange={(v) => { setWindowId(v); setPage(1); }} empty="All windows"
            options={windows.data?.data.map((w) => ({ value: w.id, label: w.name })) ?? []} />
        </div>
        {STATUSES.map((v) => (
          <button key={v} className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>
            {v === "" ? "All but drafts" : v.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      <ErrorBox error={list.error ?? windows.error} />
      <div className={selected ? "split drawer-split" : undefined} style={{ ["--aside" as string]: "400px" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Student</th><th>Matric</th><th>Window</th><th>1st choice</th><th>Submitted</th><th>Status</th></tr></thead>
              <tbody>
                {list.data?.data.map((a) => (
                  <tr key={a.id} className={`clickable ${selected === a.id ? "selected" : ""}`} onClick={() => setSelected(a.id)}>
                    <td>{a.student.name} {!a.student.verified && <span className="badge warn">not verified</span>}</td>
                    <td data-label="Matric">{a.student.matricNumber ?? "—"}</td>
                    <td data-label="Window">{a.window.name}</td>
                    <td data-label="1st choice" className="small">{a.preferences[0] ? `${a.preferences[0].property.name} · ${a.preferences[0].roomType.name}` : "—"}</td>
                    <td data-label="Submitted" className="small">{dateTime(a.submittedAt)}</td>
                    <td data-label="Status"><StatusBadge value={a.status} /></td>
                  </tr>
                ))}
                {!list.loading && list.data?.data.length === 0 && <tr><td colSpan={6} className="muted">No applications here.</td></tr>}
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

export default function ApplicationsPage() {
  return (
    <Suspense>
      <Applications />
    </Suspense>
  );
}
