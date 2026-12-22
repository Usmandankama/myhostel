"use client";
import { useState } from "react";
import { Done, ErrorBox, Loading, Pager, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { useAction, useApi } from "@/lib/use-api";

type Profile = {
  matricNumber: string;
  programme: string;
  gender: string;
  emergencyContact: { name: string; phone: string; relationship: string };
  idDocumentUrl: string | null;
  verified: boolean;
  verifiedAt: string | null;
};

export default function StudentsPage() {
  const [q, setQ] = useState("");
  const [verified, setVerified] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const list = useApi(
    () => api.v1.students.get({ query: { q: q || undefined, verified: verified === "" ? undefined : verified === "true", page, pageSize: 20, sort: "name" } }),
    [q, verified, page],
  );
  const one = useApi(() => (selected ? api.v1.students({ id: selected }).get() : null), [selected]);
  const verify = useAction();
  const st = one.data?.data;
  const profile = st?.profile as Profile | null | undefined;

  return (
    <>
      <div className="row between">
        <h1 className="section-title">Students</h1>
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          <input className="input fixed" style={{ ["--w" as string]: "240px" }} placeholder="Search name, email, matric" onKeyDown={(e) => { if (e.key === "Enter") { setQ(e.currentTarget.value); setPage(1); } }} />
          {(["", "false", "true"] as const).map((v) => (
            <button key={v} className="chip" aria-pressed={verified === v} onClick={() => { setVerified(v); setPage(1); }}>
              {v === "" ? "All" : v === "true" ? "Verified" : "Not verified"}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox error={list.error} />
      <div className={selected ? "split drawer-split" : undefined} style={{ ["--aside" as string]: "360px" }}>
        <div className="stack">
          <div className="table-box">
            <table className="t">
              <thead><tr><th>Name</th><th>Email</th><th>Matric</th><th>Profile</th><th>Account</th><th>Joined</th></tr></thead>
              <tbody>
                {list.data?.data.map((s) => {
                  const p = s.profile as Profile | null;
                  return (
                    <tr key={s.id} className={`clickable ${selected === s.id ? "selected" : ""}`} onClick={() => setSelected(s.id)}>
                      <td>{s.name}</td>
                      <td data-label="Email">{s.email} {!s.emailVerified && <span className="badge warn">unconfirmed</span>}</td>
                      <td data-label="Matric">{p?.matricNumber ?? "—"}</td>
                      <td data-label="Profile">{!p ? <span className="badge">none</span> : p.verified ? <span className="badge ok">verified</span> : <span className="badge warn">to verify</span>}</td>
                      <td data-label="Account"><StatusBadge value={s.status} /></td>
                      <td data-label="Joined">{date(s.joinedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list.loading && <Loading />}
          <Pager page={list.data?.page} onPage={setPage} />
        </div>

        {selected && (
          <aside className="card stack pin drawer">
            <div className="row between"><strong>Student</strong><button className="btn sm" onClick={() => setSelected(undefined)}>Close</button></div>
            <ErrorBox error={one.error} />
            {one.loading && <Loading />}
            {st && (
              <>
                <div className="stack" style={{ ["--gap" as string]: "2px" }}>
                  <strong style={{ fontSize: 18 }}>{st.name}</strong>
                  <span className="small muted">{st.email} · {st.phone ?? "no phone"}</span>
                </div>
                {profile ? (
                  <dl className="stack small" style={{ ["--gap" as string]: "6px", margin: 0 }}>
                    <div><dt className="muted">Matric</dt><dd style={{ margin: 0 }}>{profile.matricNumber}</dd></div>
                    <div><dt className="muted">Programme</dt><dd style={{ margin: 0 }}>{profile.programme}</dd></div>
                    <div><dt className="muted">Gender</dt><dd style={{ margin: 0 }}>{profile.gender}</dd></div>
                    <div><dt className="muted">Emergency contact</dt><dd style={{ margin: 0 }}>{profile.emergencyContact.name} ({profile.emergencyContact.relationship}) · {profile.emergencyContact.phone}</dd></div>
                    <div><dt className="muted">ID document</dt><dd style={{ margin: 0 }}>{profile.idDocumentUrl ? <a href={profile.idDocumentUrl} target="_blank" rel="noreferrer">Open</a> : "None"}</dd></div>
                    <div><dt className="muted">Verified</dt><dd style={{ margin: 0 }}>{profile.verified ? dateTime(profile.verifiedAt) : "Not yet"}</dd></div>
                  </dl>
                ) : (
                  <p className="small muted">No student profile yet.</p>
                )}
                <ErrorBox error={verify.error} />
                <Done message={verify.done} />
                {profile && !profile.verified && (
                  <button className="btn primary" disabled={verify.busy} onClick={() => verify.run(async () => {
                    await call(api.v1.students({ id: selected }).verify.post());
                    one.reload();
                    list.reload();
                    return "Verified. The student gets a notification.";
                  })}>Verify enrolment</button>
                )}
              </>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
