"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session";
import { Logo } from "./ui";

export function Header() {
  const s = useSession();
  const path = usePathname();
  const here = (href: string) => (path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined);

  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand">
          <Logo size={40} />
          MyHostel
        </Link>
        <nav aria-label="Main" className="nav">
          <Link href="/search" aria-current={here("/search")}>Find a room</Link>
          {s.role === "student" && <Link href="/apply" aria-current={here("/apply")}>Apply</Link>}
          {s.user && <Link href="/my-stay" aria-current={here("/my-stay")}>My stay</Link>}
          {s.isStaff && <Link href="/staff" aria-current={here("/staff")}>Staff console</Link>}
        </nav>
        <div className="row" style={{ ["--gap" as string]: "10px" }}>
          {s.loading ? null : s.user ? (
            <>
              {s.memberships.length > 1 ? (
                <label className="small muted row" style={{ ["--gap" as string]: "6px" }}>
                  University
                  <select
                    className="input sm"
                    style={{ width: "auto" }}
                    value={s.current?.universityId}
                    onChange={(e) => s.switchUniversity(e.target.value)}
                  >
                    {s.memberships.map((m) => (
                      <option key={m.universityId} value={m.universityId}>
                        {m.name} · {m.role.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                s.current && (
                  <span className="small muted">
                    {s.current.name} · {s.current.role.replace(/_/g, " ")}
                  </span>
                )
              )}
              <span className="badge" title={s.user.email}>{s.user.name}</span>
              <button className="btn sm" onClick={s.signOut}>Sign out</button>
            </>
          ) : (
            <>
              <Link className="btn" href="/login">Log in</Link>
              <Link className="btn primary" href="/register">Create account</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
