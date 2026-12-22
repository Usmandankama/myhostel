"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api, call } from "@/lib/api";
import { dateTime, initials } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";
import { ErrorBox, Loading, Pager } from "./ui";

/** A round header button with a panel under it. Closes on Escape, a click elsewhere, or a new page. */
function HeaderPanel({ label, className, icon, onOpen, children }: { label: string; className: string; icon: ReactNode; onOpen?: () => void; children: (close: () => void) => ReactNode }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string>();
  const open = openOn === path;
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpenOn(undefined);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpenOn(undefined);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      ref={box}
      className="header-panel"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        close();
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpenOn(open ? undefined : path);
        }}
      >
        {icon}
      </button>
      {open && <div className="panel">{children(close)}</div>}
    </div>
  );
}

export function Notifications() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const notes = useApi(
    () => api.v1.notifications.get({ query: { page, pageSize: 5, unread: unreadOnly ? true : undefined } }),
    [page, unreadOnly],
  );
  const marking = useAction();
  const unread = notes.data?.unreadCount ?? 0;

  return (
    <HeaderPanel
      label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className="bell"
      onOpen={notes.reload}
      icon={
        <>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 8.5a5 5 0 0110 0c0 4.5 1.8 5.5 1.8 5.5H3.2S5 13 5 8.5zM8.4 16.8a1.9 1.9 0 003.2 0" />
          </svg>
          {unread > 0 && <span className="bell-dot" />}
        </>
      }
    >
      {(close) => (
        <div className="stack" style={{ ["--gap" as string]: "12px" }}>
          <div className="row between">
            <h2 style={{ fontSize: 18 }}>Notifications</h2>
            <button className="link-btn" disabled={marking.busy || !unread} onClick={() => marking.run(async () => { await call(api.v1.notifications["read-all"].post()); notes.reload(); })}>
              Mark all read
            </button>
          </div>
          <div>
            <button className="chip" aria-pressed={unreadOnly} onClick={() => { setUnreadOnly(!unreadOnly); setPage(1); }}>Unread only</button>
          </div>
          <ErrorBox error={notes.error ?? marking.error} />
          {notes.loading && !notes.data && <Loading />}
          {notes.data?.data.length === 0 && <p className="muted small">Nothing here yet.</p>}
          {notes.data?.data.map((n) => (
            <article key={n.id} className="note" data-unread={!n.read || undefined}>
              <strong>{n.title}</strong>
              <span>{n.body}</span>
              <span className="row muted" style={{ ["--gap" as string]: "10px" }}>
                {dateTime(n.createdAt)}
                {n.link && <a href={n.link} onClick={() => openLink(n.link!, close)}>Open</a>}
                {!n.read && (
                  <button className="link-btn" disabled={marking.busy} onClick={() => marking.run(async () => { await call(api.v1.notifications({ id: n.id }).read.post()); notes.reload(); })}>
                    Mark read
                  </button>
                )}
              </span>
            </article>
          ))}
          {notes.data && notes.data.page.total > notes.data.page.pageSize && <Pager page={notes.data.page} onPage={setPage} />}
        </div>
      )}
    </HeaderPanel>
  );
}

/** A link to a section of the page already open only scrolls, so reload to show what's new there. */
function openLink(link: string, close: () => void) {
  close();
  if (link.includes("#") && new URL(link, window.location.href).pathname === window.location.pathname) setTimeout(() => window.location.reload());
}

/** Picks the university the app is showing. */
export function UniversitySelect() {
  const s = useSession();
  return (
    <select className="input sm" style={{ width: "auto", maxWidth: "100%" }} value={s.current?.universityId} onChange={(e) => s.switchUniversity(e.target.value)}>
      {s.memberships.map((m) => (
        <option key={m.universityId} value={m.universityId}>
          {m.name} · {m.role.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

/** The bell and initials in the My stay header. */
export function AccountBar() {
  const s = useSession();
  if (!s.user) return null;
  return (
    <div className="header-actions">
      {s.current && <Notifications />}
      <HeaderPanel label={`Account menu for ${s.user.name}`} className="avatar" icon={initials(s.user.name)}>
        {(close) => (
          <div className="stack" style={{ ["--gap" as string]: "12px" }}>
            <div className="stack small" style={{ ["--gap" as string]: "2px" }}>
              <strong style={{ fontSize: 15 }}>{s.user!.name}</strong>
              <span className="muted">{s.user!.email}</span>
              {s.current && s.memberships.length === 1 && <span className="muted">{s.current.name}</span>}
            </div>
            {s.memberships.length > 1 && (
              <label className="stack small muted" style={{ ["--gap" as string]: "6px" }}>
                University
                <UniversitySelect />
              </label>
            )}
            <nav aria-label="Account" className="panel-links" onClick={(e) => (e.target as Element).closest("a") && close()}>
              <Link href="/search">Find a room</Link>
              {s.role === "student" && <Link href="/apply">My application</Link>}
              <Link href="/my-stay/account">Your account</Link>
              <button type="button" onClick={s.signOut}>Sign out</button>
            </nav>
          </div>
        )}
      </HeaderPanel>
    </div>
  );
}
