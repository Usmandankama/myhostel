"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Done, ErrorBox, Field } from "@/components/ui";
import { api, call } from "@/lib/api";
import { safeNext, useNextParam, withNext } from "@/lib/next-path";
import { useSession } from "@/lib/session";
import { useAction } from "@/lib/use-api";

const DEMO = ["admin@demo.test", "manager@demo.test", "student@demo.test", "new.student@demo.test"];

export default function LoginPage() {
  const router = useRouter();
  const session = useSession();
  const act = useAction();
  const resend = useAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const next = useNextParam();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await act.run(async () => {
      await call(api.auth.login.post({ email, password }));
      const me = await session.refresh();
      const role = me?.memberships[0]?.role;
      router.push(safeNext(next) ?? (role === "student" ? "/my-stay" : role ? "/staff" : "/"));
    });
  }

  return (
    <AuthShell title="Log in" intro="Students and housing office staff sign in here.">
      <form className="stack" onSubmit={submit}>
        <Field label="Email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={act.error} autoComplete="username" />
        <Field label="Password" name="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} error={act.error} autoComplete="current-password" />
        <ErrorBox error={act.error} />
        {act.error?.code === "EMAIL_NOT_VERIFIED" && (
          <div className="row">
            <button
              type="button"
              className="btn sm"
              disabled={resend.busy}
              onClick={() =>
                resend.run(async () => {
                  await call(api.auth["resend-verification"].post({ email }));
                  return "Sent. Open the link from the email (Mailpit, or the API's console).";
                })
              }
            >
              Resend verification email
            </button>
            <Done message={resend.done} />
          </div>
        )}
        <button className="btn primary" disabled={act.busy}>{act.busy ? "Signing in…" : "Log in"}</button>
        <div className="row between small">
          <Link href="/forgot-password">Forgot password?</Link>
          <Link href={withNext("/register", next)}>Create a student account</Link>
        </div>
      </form>
      <div className="stack small" style={{ ["--gap" as string]: "8px", borderTop: "1px solid var(--line)", paddingTop: 16 }}>
        <span className="muted">Seeded accounts (password <code>password123</code>):</span>
        <div className="row" style={{ ["--gap" as string]: "6px" }}>
          {DEMO.map((d) => (
            <button key={d} type="button" className="chip" onClick={() => { setEmail(d); setPassword("password123"); }}>
              {d}
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}
