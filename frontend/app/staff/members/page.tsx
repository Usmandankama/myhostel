"use client";
import { useState } from "react";
import { PropertyCheckboxes, useProperties } from "@/components/property-picker";
import { Done, ErrorBox, Field, Loading, Pager, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, formValues } from "@/lib/format";
import { useAction, useApi } from "@/lib/use-api";

const ROLES = ["property_manager", "uni_admin"] as const;
type StaffRole = (typeof ROLES)[number];

export default function MembersPage() {
  const [page, setPage] = useState(1);
  const [role, setRole] = useState("");
  const [editing, setEditing] = useState<string>();
  const list = useApi(
    () => api.v1.members.get({ query: { page, pageSize: 20, role: (role || undefined) as StaffRole | undefined } }),
    [page, role],
  );
  const properties = useProperties();
  const propName = (id: string) => properties.data?.data.find((p) => p.id === id)?.name ?? id.slice(0, 8);
  const invite = useAction();
  const row = useAction();

  return (
    <>
      <div className="row between">
        <h1 className="section-title">Staff</h1>
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          {["", ...ROLES].map((r) => (
            <button key={r} className="chip" aria-pressed={role === r} onClick={() => { setRole(r); setPage(1); }}>{r ? r.replace("_", " ") : "All roles"}</button>
          ))}
        </div>
      </div>
      <ErrorBox error={list.error ?? row.error} />
      <Done message={row.done} />
      <div className="table-box">
        <table className="t">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Properties</th><th>Status</th><th>Since</th><th></th></tr></thead>
          <tbody>
            {list.data?.data.map((m) =>
              editing === m.id ? (
                <tr key={m.id}>
                  <td colSpan={7}>
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        row.run(async () => {
                          await call(api.v1.members({ id: m.id }).patch({
                            role: f.get("role") as StaffRole,
                            status: f.get("status") as "active" | "revoked",
                            propertyIds: f.getAll("propertyIds").map(String),
                          }));
                          setEditing(undefined);
                          list.reload();
                          return `Updated ${m.name}.`;
                        });
                      }}
                    >
                      <strong>{m.name}</strong>
                      <div className="form-grid">
                        <Select label="Role" name="role" options={ROLES} defaultValue={m.role} />
                        <Select label="Status" name="status" options={["active", "revoked"]} defaultValue={m.status} />
                      </div>
                      <PropertyCheckboxes name="propertyIds" selected={m.propertyIds} />
                      <div className="row"><button className="btn primary sm" disabled={row.busy}>Save</button><button type="button" className="btn sm" onClick={() => setEditing(undefined)}>Cancel</button></div>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td data-label="Email">{m.email} {m.invitePending && <span className="badge warn">invite pending</span>}</td>
                  <td data-label="Role">{m.role.replace("_", " ")}</td>
                  <td data-label="Properties" className="small">{m.propertyIds.map(propName).join(", ") || "—"}</td>
                  <td data-label="Status"><StatusBadge value={m.status} /></td>
                  <td data-label="Since">{date(m.createdAt)}</td>
                  <td className="row" style={{ ["--gap" as string]: "6px" }}>
                    <button className="btn sm" onClick={() => setEditing(m.id)}>Edit</button>
                    {m.invitePending && (
                      <button className="btn sm" disabled={row.busy} onClick={() => row.run(async () => {
                        await call(api.v1.members({ id: m.id })["resend-invite"].post());
                        return `Invite sent again to ${m.email}.`;
                      })}>Resend invite</button>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {list.loading && <Loading />}
      <Pager page={list.data?.page} onPage={setPage} />

      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = formValues(form);
          const propertyIds = new FormData(form).getAll("propertyIds").map(String);
          invite.run(async () => {
            await call(api.v1.members.post({ email: v.email ?? "", name: v.name ?? "", role: v.role as StaffRole, propertyIds }));
            form.reset();
            list.reload();
            return "Invited. The invite email links to /reset-password?invite=1.";
          });
        }}
      >
        <h2 style={{ fontSize: 20 }}>Invite a staff member</h2>
        <div className="form-grid">
          <Field label="Name" name="name" required error={invite.error} />
          <Field label="Email" name="email" type="email" required error={invite.error} />
          <Select label="Role" name="role" options={ROLES} error={invite.error} />
        </div>
        <PropertyCheckboxes name="propertyIds" />
        <ErrorBox error={invite.error} />
        <Done message={invite.done} />
        <div><button className="btn primary" disabled={invite.busy}>Send invite</button></div>
      </form>
    </>
  );
}
