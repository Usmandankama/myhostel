"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Done, ErrorBox } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useAction } from "@/lib/use-api";

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const act = useAction();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    act.run(async () => {
      await call(api.auth["verify-email"].post({ token }));
      return "Your email is confirmed. You can log in now.";
    });
  }, [act, token]);

  return (
    <>
      {act.busy && <p className="muted">Confirming…</p>}
      <ErrorBox error={act.error} />
      <Done message={act.done} />
      <Link className="btn primary" href="/login">Go to log in</Link>
    </>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthShell title="Confirm your email">
      <Suspense>
        <Verify />
      </Suspense>
    </AuthShell>
  );
}
