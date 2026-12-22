"use client";
import Link from "next/link";
import { useState } from "react";
import { Done, ErrorBox, Field, Gate, Loading, Pager, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, formValues, perPeriod, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

export default function MyStayPage() {
  const s = useSession();
  const ready = !!s.current;
  const isStudent = s.role === "student";
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const notes = useApi(
    () => (ready ? api.v1.notifications.get({ query: { page, pageSize: 10, unread: unreadOnly ? true : undefined } }) : null),
    [ready, page, unreadOnly],
  );
  const news = useApi(() => (ready ? api.v1.announcements.get({ query: { pageSize: 10 } }) : null), [ready]);
  const profile = useApi(() => (isStudent ? api.v1.me["student-profile"].get() : null), [isStudent]);
  const uni = useApi(() => (ready ? api.v1.university.get() : null), [ready]);
  const account = useAction();
  const marking = useAction();
  const answering = useAction();
  const applications = useApi(() => (isStudent ? api.v1.applications.mine.get() : null), [isStudent]);
  const offers = useApi(() => (isStudent ? api.v1.offers.mine.get({ query: {} }) : null), [isStudent]);
  const bookings = useApi(() => (isStudent ? api.v1.bookings.mine.get() : null), [isStudent]);

  if (s.loading) return <main className="wrap page"><Loading /></main>;
  if (!s.user) return <main className="wrap page"><Gate need="signin" /></main>;

  const p = profile.data?.data;
  const apps = applications.data?.data ?? [];
  const offerList = offers.data?.data ?? [];
  const bookingList = bookings.data?.data ?? [];
  const pendingOffers = offerList.filter((o) => o.status === "pending");
  const journey = [
    { label: "Account", done: true },
    { label: "Email confirmed", done: s.user.emailVerified },
    { label: "Student profile", done: !!p },
    { label: "Verified by housing office", done: !!p?.verified },
    { label: "Applied", done: apps.some((a) => !["draft", "withdrawn"].includes(a.status)) },
    { label: "Room offered", done: offerList.length > 0 },
    { label: "Booked", done: bookingList.some((b) => b.status !== "cancelled") },
    { label: "Moved in", done: bookingList.some((b) => b.status === "checked_in" || b.status === "checked_out") },
  ];

  /** Accepts or declines an offer, then reloads what it changes. */
  const answer = (id: string, accept: boolean) =>
    answering.run(async () => {
      if (accept) await call(api.v1.offers({ id }).accept.post());
      else await call(api.v1.offers({ id }).decline.post());
      offers.reload();
      bookings.reload();
      applications.reload();
      return accept ? "Offer accepted. See your booking below for anything left to pay." : "Offer declined.";
    });

  return (
    <main className="wrap page stack" style={{ ["--gap" as string]: "28px" }}>
      <div className="stack" style={{ ["--gap" as string]: "6px" }}>
        <h1 style={{ fontSize: "clamp(30px, 5vw, 40px)", lineHeight: 1.15 }}>Hi {s.user.name.split(" ")[0]}</h1>
        <p className="muted">
          {uni.data?.data.name ?? s.current?.name} · {s.role?.replace(/_/g, " ")} · timezone {uni.data?.data.timezone ?? s.current?.timezone}
        </p>
      </div>

      {isStudent && (
        <ol className="row" aria-label="Your progress" style={{ listStyle: "none", padding: 0, margin: 0, ["--gap" as string]: "8px" }}>
          {journey.map((j) => (
            <li key={j.label} className={`badge ${j.done ? "ok" : ""}`} style={{ padding: "8px 14px", fontSize: 13 }}>
              {j.done ? "✓ " : ""}{j.label}
            </li>
          ))}
        </ol>
      )}
      {isStudent && !p && !profile.loading && (
        <div className="alert info">Your student profile is empty. <Link href="/apply">Fill it in</Link> so the housing office can verify you.</div>
      )}

      <div className="split" style={{ ["--aside" as string]: "380px", ["--split-gap" as string]: "32px" }}>
        <div className="stack" style={{ ["--gap" as string]: "24px" }}>
          {isStudent && (
            <section className="card stack">
              <div className="row between">
                <h2 style={{ fontSize: 22 }}>Your housing</h2>
                <Link className="btn sm" href="/apply">{apps.length ? "View application" : "Apply"}</Link>
              </div>
              <ErrorBox error={applications.error ?? offers.error ?? bookings.error ?? answering.error} />
              <Done message={answering.done} />
              {(applications.loading || offers.loading || bookings.loading) && <Loading />}

              {pendingOffers.map((o) => (
                <article key={o.id} className="card tight stack" style={{ background: "var(--accent-tint)" }}>
                  <div className="row between">
                    <strong>You've been offered room {o.room.number}</strong>
                    <span className="small">Answer by {dateTime(o.expiresAt)}</span>
                  </div>
                  <span className="small">
                    {o.room.property.name} · {o.room.block.name} · {o.room.roomType.name} · {rm(o.room.priceSen)} {perPeriod(o.room.roomType.billingPeriod)}
                  </span>
                  <span className="small muted">
                    {o.window.name}: {date(o.window.tenancyStart)} to {date(o.window.tenancyEnd)} · deposit {rm(o.window.depositSen)} · reservation fee {rm(o.window.reservationFeeSen)}
                    {o.window.depositSen + o.window.reservationFeeSen > 0 && <> · pay within {o.window.paymentDueDays} {o.window.paymentDueDays === 1 ? "day" : "days"} of accepting</>}
                  </span>
                  <div className="row" style={{ ["--gap" as string]: "8px" }}>
                    <button className="btn primary sm" disabled={answering.busy} onClick={() => answer(o.id, true)}>Accept offer</button>
                    <button className="btn sm" disabled={answering.busy} onClick={() => { if (confirm("Decline this room? The housing office may offer you another one.")) answer(o.id, false); }}>Decline</button>
                  </div>
                </article>
              ))}

              {bookingList.map((b) => (
                <article key={b.id} className="card tight row between">
                  <div className="stack" style={{ ["--gap" as string]: "4px" }}>
                    <strong>Room {b.room.number} · {b.room.property.name}</strong>
                    <span className="small muted">{b.window.name} · {date(b.startDate)} to {date(b.endDate)} · {b.room.roomType.name}</span>
                    {b.invoice && b.invoice.status !== "void" && (
                      <span className="small">
                        {b.invoice.number}: {b.invoice.balanceSen ? <><strong>{rm(b.invoice.balanceSen)}</strong> left to pay of {rm(b.invoice.totalSen)}</> : <>{rm(b.invoice.totalSen)} paid in full</>}
                      </span>
                    )}
                    {b.status === "pending_payment" && (
                      <span className="small">
                        Pay at the housing office{b.invoice && <> by <strong>{date(b.invoice.dueOn)}</strong></>} to confirm your place.
                        {b.invoice?.status === "unpaid" && " If nothing is paid by then, your booking is cancelled."} Online payment is coming soon.
                      </span>
                    )}
                    {b.status === "cancelled" && b.cancelReason && <span className="small">Cancelled: {b.cancelReason}</span>}
                  </div>
                  <StatusBadge value={b.status} />
                </article>
              ))}

              {apps.filter((a) => a.status !== "withdrawn").map((a) => (
                <div key={a.id} className="row between small">
                  <span>Application · {a.window.name} · {a.preferences.map((x) => `${x.property.name} (${x.roomType.name})`).join(", ") || "no choices yet"}</span>
                  <StatusBadge value={a.status} />
                </div>
              ))}
              {offerList.filter((o) => o.status !== "pending" && o.status !== "accepted").map((o) => (
                <div key={o.id} className="row between small muted">
                  <span>Offer of room {o.room.number}, {o.room.property.name}</span>
                  <StatusBadge value={o.status} />
                </div>
              ))}
              {!applications.loading && !apps.length && !bookingList.length && (
                <p className="muted small">You haven't applied yet. <Link href="/apply">Apply for a room</Link>.</p>
              )}
            </section>
          )}
          <section className="card stack">
            <div className="row between">
              <h2 style={{ fontSize: 22 }}>
                Notifications {notes.data ? <span className="badge accent">{notes.data.unreadCount} unread</span> : null}
              </h2>
              <div className="row" style={{ ["--gap" as string]: "8px" }}>
                <button className="chip" aria-pressed={unreadOnly} onClick={() => { setUnreadOnly(!unreadOnly); setPage(1); }}>Unread only</button>
                <button className="btn sm" disabled={marking.busy} onClick={() => marking.run(async () => { await call(api.v1.notifications["read-all"].post()); notes.reload(); })}>Mark all read</button>
              </div>
            </div>
            <ErrorBox error={notes.error ?? marking.error} />
            {notes.loading && <Loading />}
            {notes.data?.data.length === 0 && <p className="muted">Nothing here yet.</p>}
            {notes.data?.data.map((n) => (
              <article key={n.id} className="card tight row between" style={{ background: n.read ? "var(--card)" : "var(--accent-tint)" }}>
                <div className="stack grow" style={{ ["--gap" as string]: "4px" }}>
                  <strong>{n.title}</strong>
                  <span className="small">{n.body}</span>
                  <span className="small muted">{dateTime(n.createdAt)} · {n.type}{n.link ? <> · <a href={n.link}>open</a></> : null}</span>
                </div>
                {!n.read && (
                  <button className="btn sm" onClick={() => marking.run(async () => { await call(api.v1.notifications({ id: n.id }).read.post()); notes.reload(); })}>Mark read</button>
                )}
              </article>
            ))}
            <Pager page={notes.data?.page} onPage={setPage} />
          </section>

          <form
            className="card stack"
            onSubmit={(e) => {
              e.preventDefault();
              const v = formValues(e.currentTarget);
              account.run(async () => {
                await call(api.v1.me.patch({ name: v.name, phone: v.phone ?? null }));
                await s.refresh();
                return "Saved.";
              });
            }}
          >
            <h2 style={{ fontSize: 22 }}>Your account</h2>
            <div className="form-grid">
              <Field label="Name" name="name" defaultValue={s.user.name} required error={account.error} />
              <Field label="Phone" name="phone" defaultValue={s.user.phone ?? ""} error={account.error} />
              <Field label="Email" value={s.user.email} readOnly hint={s.user.emailVerified ? "Confirmed" : "Not confirmed"} />
            </div>
            <ErrorBox error={account.error} />
            <Done message={account.done} />
            <div><button className="btn primary" disabled={account.busy}>Save</button></div>
          </form>
        </div>

        <aside className="stack" style={{ ["--gap" as string]: "24px" }}>
          <section className="card stack">
            <h2 style={{ fontSize: 20 }}>Notices</h2>
            <ErrorBox error={news.error} />
            {news.loading && <Loading />}
            {news.data?.data.length === 0 && <p className="muted small">No announcements.</p>}
            {news.data?.data.map((a) => (
              <article key={a.id} className="stack" style={{ ["--gap" as string]: "4px", borderTop: "1px solid var(--line-2)", paddingTop: 12 }}>
                <span className="small muted">{dateTime(a.createdAt)}{a.propertyId ? "" : " · university-wide"}</span>
                <strong>{a.title}</strong>
                <span className="small" style={{ whiteSpace: "pre-wrap" }}>{a.body}</span>
              </article>
            ))}
          </section>
          {isStudent && (
            <section className="card stack">
              <h2 style={{ fontSize: 20 }}>Your documents</h2>
              {p?.idDocumentUrl ? <a href={p.idDocumentUrl} target="_blank" rel="noreferrer">ID document</a> : <span className="small muted">No ID document uploaded.</span>}
              <span className="small muted">Your tenancy contract will appear here in a later update.</span>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
