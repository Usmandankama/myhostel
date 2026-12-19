"use client";
import { type ReactNode, useId, useState } from "react";
import type { apiError } from "@/lib/api";
import { label as niceLabel } from "@/lib/format";

type Err = ReturnType<typeof apiError> | undefined;

export function Logo() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#C2410C" />
      <path d="M9 23V14l7-5 7 5v9h-5v-5h-4v5z" fill="#FFFFFF" />
    </svg>
  );
}

/** The API's error message, its field errors, the code and the request id for the logs. */
export function ErrorBox({ error }: { error: Err }) {
  if (!error) return null;
  const fields = Object.entries(error.fields ?? {});
  return (
    <div className="alert error" role="alert">
      <strong>{error.message}</strong>
      {fields.length > 0 && (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {fields.map(([k, v]) => (
            <li key={k}>
              <code>{k}</code>: {v}
            </li>
          ))}
        </ul>
      )}
      <div className="small" style={{ marginTop: 4, opacity: 0.8 }}>
        <code>{error.code}</code>
        {error.requestId && (
          <>
            {" "}· request <code>{error.requestId}</code>
          </>
        )}
      </div>
    </div>
  );
}

export function Done({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div className="alert ok" role="status">
      {message}
    </div>
  );
}

export function Field({
  label,
  name,
  error,
  hint,
  children,
  ...input
}: {
  label: string;
  name?: string;
  error?: Err;
  hint?: ReactNode;
  children?: ReactNode;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const msg = name ? error?.fields?.[name] : undefined;
  const [shown, setShown] = useState(false);
  const id = useId();
  const describedBy = [hint && `${id}-hint`, msg && `${id}-err`].filter(Boolean).join(" ") || undefined;
  const control = { name, "aria-invalid": msg ? true : undefined, "aria-describedby": describedBy, ...input };
  return (
    <label className="field">
      <span>
        {label}
        {input.required && <span aria-hidden="true" style={{ color: "var(--accent)", marginLeft: 3 }}>*</span>}
      </span>
      {children ??
        (input.type === "password" ? (
          <span className="input-wrap">
            <input {...control} type={shown ? "text" : "password"} />
            <button type="button" className="reveal" aria-pressed={shown} onClick={() => setShown((x) => !x)}>
              {shown ? "Hide" : "Show"}
            </button>
          </span>
        ) : (
          <input {...control} />
        ))}
      {hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}
      {msg && <span className="err" id={`${id}-err`} role="alert">{msg}</span>}
    </label>
  );
}

export function Select({
  label,
  name,
  options,
  error,
  defaultValue,
  value,
  onChange,
  empty,
}: {
  label: string;
  name: string;
  options: readonly (string | { value: string; label: string })[];
  error?: Err;
  defaultValue?: string;
  value?: string;
  onChange?: (v: string) => void;
  empty?: string;
}) {
  return (
    <Field label={label} name={name} error={error}>
      <select
        name={name}
        aria-invalid={error?.fields?.[name] ? true : undefined}
        defaultValue={value === undefined ? defaultValue : undefined}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => {
          const opt = typeof o === "string" ? { value: o, label: niceLabel(o) } : o;
          return (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          );
        })}
      </select>
    </Field>
  );
}

export function Pager({
  page,
  onPage,
}: {
  page?: { page: number; pageSize: number; total: number };
  onPage: (p: number) => void;
}) {
  if (!page) return null;
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  return (
    <div className="row between small muted">
      <span>
        {page.total} total · page {page.page} of {pages}
      </span>
      <div className="row" style={{ ["--gap" as string]: "8px" }}>
        <button className="btn sm" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>
          Previous
        </button>
        <button className="btn sm" disabled={page.page >= pages} onClick={() => onPage(page.page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const tone =
    ["active", "available", "verified", "accepted", "open", "approved", "confirmed", "checked_in"].includes(value) ? "ok"
    : ["inactive", "revoked", "disabled", "blocked", "rejected", "cancelled", "declined", "expired"].includes(value) ? "bad"
    : ["maintenance", "pending", "occupied", "submitted", "under_review", "pending_payment"].includes(value) ? "warn"
    : "";
  return <span className={`badge ${tone}`}>{value.replace(/_/g, " ")}</span>;
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <p className="muted">{what}…</p>;
}

/** Shown when a page needs a signed-in user or a role. */
export function Gate({ need }: { need: "signin" | "student" | "staff" | "admin" }) {
  const text = {
    signin: "Sign in to see this page.",
    student: "This page is for students. Sign in as student@demo.test.",
    staff: "This page is for university staff. Sign in as admin@demo.test or manager@demo.test.",
    admin: "Only university admins can do this. Sign in as admin@demo.test.",
  }[need];
  return (
    <div className="card stack" style={{ maxWidth: 520 }}>
      <p>{text}</p>
      <div>
        <a className="btn primary" href="/login">
          Sign in
        </a>
      </div>
    </div>
  );
}
