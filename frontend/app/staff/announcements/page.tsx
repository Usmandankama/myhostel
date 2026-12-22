"use client";
import { useState } from "react";
import { useProperties } from "@/components/property-picker";
import { Done, ErrorBox, Field, Loading, Pager, Select } from "@/components/ui";
import { api, call } from "@/lib/api";
import { dateTime, formValues } from "@/lib/format";
import { useAction, useApi } from "@/lib/use-api";

export default function AnnouncementsPage() {
  const [page, setPage] = useState(1);
  const [propertyId, setPropertyId] = useState("");
  const [editing, setEditing] = useState<string>();
  const properties = useProperties();
  const list = useApi(() => api.v1.announcements.get({ query: { page, pageSize: 10, propertyId: propertyId || undefined } }), [page, propertyId]);
  const create = useAction();
  const row = useAction();
  const options = properties.data?.data.map((p) => ({ value: p.id, label: p.name })) ?? [];
  const propName = (id: string | null) => (id ? (options.find((o) => o.value === id)?.label ?? "a property") : "Whole university");

  return (
    <>
      <div className="row between">
        <h1 className="section-title">Announcements</h1>
        <div className="fixed" style={{ ["--w" as string]: "260px" }}>
          <Select label="Show" name="filter" value={propertyId} onChange={(v) => { setPropertyId(v); setPage(1); }} options={options} empty="All I can see" />
        </div>
      </div>

      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = formValues(form);
          create.run(async () => {
            await call(api.v1.announcements.post({ title: v.title ?? "", body: v.body ?? "", propertyId: v.propertyId ?? null }));
            form.reset();
            list.reload();
            return "Posted. Students who can see it get a notification.";
          });
        }}
      >
        <h2 style={{ fontSize: 20 }}>Post an announcement</h2>
        <div className="form-grid">
          <Field label="Title" name="title" required error={create.error} />
          <Select label="For" name="propertyId" options={options} empty="Whole university (admins only)" error={create.error} />
        </div>
        <Field label="Message" name="body" error={create.error}><textarea name="body" required /></Field>
        <ErrorBox error={create.error} />
        <Done message={create.done} />
        <div><button className="btn primary" disabled={create.busy}>Post</button></div>
      </form>

      <ErrorBox error={list.error ?? row.error} />
      {list.loading && <Loading />}
      {list.data?.data.map((a) => (
        <article key={a.id} className="card stack" style={{ ["--gap" as string]: "8px" }}>
          {editing === a.id ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const v = formValues(e.currentTarget);
                row.run(async () => {
                  await call(api.v1.announcements({ id: a.id }).patch({ title: v.title, body: v.body }));
                  setEditing(undefined);
                  list.reload();
                });
              }}
            >
              <Field label="Title" name="title" defaultValue={a.title} required />
              <Field label="Message"><textarea name="body" defaultValue={a.body} required /></Field>
              <div className="row"><button className="btn primary sm">Save</button><button type="button" className="btn sm" onClick={() => setEditing(undefined)}>Cancel</button></div>
            </form>
          ) : (
            <>
              <div className="row between">
                <strong style={{ fontSize: 17 }}>{a.title}</strong>
                <div className="row" style={{ ["--gap" as string]: "6px" }}>
                  <button className="btn sm" onClick={() => setEditing(a.id)}>Edit</button>
                  <button className="btn sm danger" onClick={() => { if (confirm("Delete this announcement?")) row.run(async () => { await call(api.v1.announcements({ id: a.id }).delete()); list.reload(); }); }}>Delete</button>
                </div>
              </div>
              <span className="small muted">{propName(a.propertyId)} · {(a.author as { name?: string } | null)?.name ?? "—"} · {dateTime(a.createdAt)}</span>
              <p style={{ whiteSpace: "pre-wrap" }}>{a.body}</p>
            </>
          )}
        </article>
      ))}
      <Pager page={list.data?.page} onPage={setPage} />
    </>
  );
}
