import type { ReactNode } from "react";
import { Logo } from "./ui";

const POINTS = [
  ["Apply once", "Rank your residences for the intake. No payment to apply."],
  ["Accept your offer", "Hold a specific room, then e-sign and pay online."],
  ["Live in it", "Bills, notices and repair requests in My stay."],
];

export function AuthShell({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <main className="wrap auth">
      <div className="auth-card stack" style={{ ["--gap" as string]: "24px" }}>
        <div className="stack" style={{ ["--gap" as string]: "10px" }}>
          <Logo size={64} />
          <h1 style={{ fontSize: 30, marginTop: 6 }}>{title}</h1>
          {intro && <p className="muted" style={{ lineHeight: 1.55 }}>{intro}</p>}
        </div>
        {children}
      </div>
      <aside className="auth-side" aria-hidden="true">
        <Logo variant="mark-white" size={72} />
        <h2 style={{ fontSize: 34, lineHeight: 1.08, letterSpacing: "-0.03em" }}>Your room near campus, sorted before semester starts.</h2>
        <ol>
          {POINTS.map(([t, d], i) => (
            <li key={t}>
              <span className="num">{i + 1}</span>
              <span className="stack" style={{ ["--gap" as string]: "4px" }}>
                <strong>{t}</strong>
                <span>{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </aside>
    </main>
  );
}
