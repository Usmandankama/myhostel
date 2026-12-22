"use client";
import { Done, ErrorBox, Field, Gate, Loading } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction } from "@/lib/use-api";

export default function AccountPage() {
  const s = useSession();
  const account = useAction();

  if (s.loading) return <main className="wrap page"><Loading /></main>;
  if (!s.user) return <main className="wrap page"><Gate need="signin" /></main>;

  return (
    <main className="wrap page stack" style={{ ["--gap" as string]: "24px" }}>
      <h1 style={{ fontSize: "clamp(28px, 4vw, 36px)" }}>Your account</h1>
      <form
        className="card stack"
        style={{ maxWidth: 720 }}
        onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.currentTarget);
          account.run(async () => {
            await call(api.v1.me.patch({ name: v.name, phone: v.phone ?? null }));
            await s.refresh();
            return "Saved.";
          });
        }}
      >
        <div className="form-grid">
          <Field label="Name" name="name" defaultValue={s.user.name} required error={account.error} />
          <Field label="Phone" name="phone" defaultValue={s.user.phone ?? ""} error={account.error} />
          <Field label="Email" value={s.user.email} readOnly hint={s.user.emailVerified ? "Confirmed" : "Not confirmed"} />
        </div>
        <ErrorBox error={account.error} />
        <Done message={account.done} />
        <div><button className="btn primary" disabled={account.busy}>Save</button></div>
      </form>
    </main>
  );
}
