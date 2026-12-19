"use client";
import { AuthShell } from "@/components/auth-shell";
import { Done, ErrorBox, Field } from "@/components/ui";
import { api, call } from "@/lib/api";
import { formValues } from "@/lib/format";
import { useAction } from "@/lib/use-api";

export default function ForgotPasswordPage() {
  const act = useAction();
  return (
    <AuthShell title="Reset your password" intro="We'll email you a link to choose a new one.">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const { email = "" } = formValues(e.currentTarget);
          act.run(async () => {
            await call(api.auth["forgot-password"].post({ email }));
            return "If that address has an account, a reset link is on its way.";
          });
        }}
      >
        <Field label="Email" name="email" type="email" required error={act.error} />
        <ErrorBox error={act.error} />
        <Done message={act.done} />
        <button className="btn primary" disabled={act.busy}>Send reset link</button>
      </form>
    </AuthShell>
  );
}
