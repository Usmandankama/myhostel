"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/lib/session";
import { AccountBar, Notifications, UniversitySelect } from "./account-bar";
import { Logo } from "./ui";

export function Header() {
  const s = useSession();
  const path = usePathname();
  // The small-screen menu belongs to the page it was opened on, so following a link closes it
  const [openOn, setOpenOn] = useState<string>();
  const open = openOn === path;
  const here = (href: string) => (path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined);

  // My stay has its own header: a student's sections, and the account behind a bell and their initials
  const stay = !!s.user && path.startsWith("/my-stay");

  return (
    <header className="site-header" data-stay={stay || undefined} onKeyDown={(e) => e.key === "Escape" && setOpenOn(undefined)}>
      <div className="wrap">
        <Link href="/" className="brand">
          <Logo size={40} />
          MyHostel
        </Link>
        <button type="button" className="menu-btn" aria-expanded={open} aria-controls="site-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpenOn(open ? undefined : path)}>
          <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
            <path d={open ? "M5 5l12 12M17 5L5 17" : "M3 6h16M3 11h16M3 16h16"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
        <div id="site-menu" className="site-menu" data-open={open || undefined} onClick={(e) => (e.target as Element).closest("a") && setOpenOn(undefined)}>
          <nav aria-label="Main" className="nav">
            {stay && s.role === "student" ? (
              <>
                <Link href="/my-stay" aria-current={path === "/my-stay" ? "page" : undefined}>My stay</Link>
                <Link href="/my-stay#bills">Bills</Link>
                <Link href="/my-stay#repairs">Repairs</Link>
                <Link href="/my-stay#notices">Notices</Link>
              </>
            ) : (
              <>
                <Link href="/search" aria-current={here("/search")}>Find a room</Link>
                {s.role === "student" && <Link href="/apply" aria-current={here("/apply")}>Apply</Link>}
                {s.user && <Link href="/my-stay" aria-current={here("/my-stay")}>My stay</Link>}
                {s.isStaff && <Link href="/staff" aria-current={here("/staff")}>Staff console</Link>}
              </>
            )}
          </nav>
          {!stay && <div className="row account" style={{ ["--gap" as string]: "10px" }}>
            {s.loading ? null : s.user ? (
              <>
                {s.memberships.length > 1 ? (
                  <label className="small muted row" style={{ ["--gap" as string]: "6px" }}>
                    University
                    <UniversitySelect />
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
          </div>}
        </div>
        {stay ? <AccountBar /> : s.isStaff && <div className="header-actions"><Notifications /></div>}
      </div>
    </header>
  );
}
