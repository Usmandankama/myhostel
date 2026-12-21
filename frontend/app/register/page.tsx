"use client";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Done, ErrorBox, Field } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues } from "@/lib/format";
import { useNextParam, withNext } from "@/lib/next-path";
import { useAction } from "@/lib/use-api";

export default function RegisterPage() {
  const act = useAction();
  const next = useNextParam();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    await act.run(async () => {
      await call(
        api.auth.register.post({
          email: v.email ?? "",
          password: v.password ?? "",
          name: v.name ?? "",
          phone: v.phone,
          universitySlug: v.universitySlug ?? "",
        }),
      );
      return "Account created. Check your email for the verification link (Mailpit at localhost:8025, or the API's console when SMTP_URL is empty).";
    });
  }

  return (
    <AuthShell title="Create a student account" intro="Use your university email. You'll confirm it before you can sign in.">
      <form className="stack" onSubmit={submit}>
        <Field label="Full name" name="name" required error={act.error} />
        <Field label="Email" name="email" type="email" required error={act.error} />
        <Field label="Mobile number" name="phone" type="tel" placeholder="+60 12-345 6789" error={act.error} />
        <Field label="Password" name="password" type="password" required minLength={8} error={act.error} hint="At least 8 characters." />
        <Field label="University" name="universitySlug" defaultValue="demo" required error={act.error} hint={<>Slug: <code>demo</code> or <code>kolej-contoh</code></>} />
        <ErrorBox error={act.error} />
        <Done message={act.done} />
        <button className="btn primary" disabled={act.busy}>{act.busy ? "Creating…" : "Create account"}</button>
        <p className="small">Already have one? <Link href={withNext("/login", next)}>Log in</Link></p>
      </form>
    </AuthShell>
  );
}
