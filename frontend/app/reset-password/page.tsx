"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Done, ErrorBox, Field } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues } from "@/lib/format";
import { useAction } from "@/lib/use-api";

function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const invite = params.get("invite") === "1";
  const act = useAction();

  return (
    <AuthShell
      title={invite ? "Set up your staff account" : "Choose a new password"}
      intro={invite ? "You've been invited to the housing office. Choose a password to finish." : undefined}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.currentTarget);
          act.run(async () => {
            await call(api.auth["reset-password"].post({ token, password: v.password ?? "" }));
            return "Password saved. You can log in now.";
          });
        }}
      >
        <Field label="New password" name="password" type="password" minLength={8} required error={act.error} />
        <ErrorBox error={act.error} />
        <Done message={act.done} />
        <button className="btn primary" disabled={act.busy || !!act.done}>Save password</button>
        {act.done && <Link href="/login">Go to log in</Link>}
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
