"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Bills, myInvoices } from "@/components/bills";
import { Done, ErrorBox, Gate, Loading, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, daysUntil, label, rm, timeLeft } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAction, useApi } from "@/lib/use-api";

const STEPS = ["Applied", "Offer received", "Room booked", "Contract signed", "Paid & moved in"];

type Booking = NonNullable<Awaited<ReturnType<typeof api.v1.bookings.mine.get>>["data"]>["data"][number];
type Room = Booking["room"];

/** A room with its photo: one on offer, or the one the student has. */
function RoomCard({ room, eyebrow, badge, dates, price, offer, children }: { room: Room; eyebrow: string; badge: ReactNode; dates: string; price: string; offer?: boolean; children: ReactNode }) {
  const type = useApi(() => api.v1["room-types"]({ id: room.roomType.id }).get(), [room.roomType.id]);
  const photo = type.data?.data.media.find((m) => m.kind === "photo");
  return (
    <article className="card room-card" data-offer={offer || undefined}>
      <div className="room-photo">
        {photo ? <img src={photo.url} alt={photo.caption || `${room.roomType.name} room`} /> : !type.loading && "No photo yet"}
      </div>
      <div className="room-body">
        <div className="row between">
          <span className="eyebrow">{eyebrow}</span>
          {badge}
        </div>
        <h2>{room.property.name} · {room.block.name}, Room {room.number}</h2>
        <div className="room-facts">
          <span>{room.roomType.name}</span>
          <span>{dates}</span>
          <span><strong>{price}</strong>/{room.roomType.billingPeriod}</span>
        </div>
        {children}
      </div>
    </article>
  );
}

function moveIn(b: Booking) {
  if (b.status === "checked_in") return `Moved in ${date(b.checkedInAt)}.`;
  const wait = daysUntil(b.startDate);
  if (wait > 1) return `Move in from ${date(b.startDate)}, in ${wait} days.`;
  return wait === 1 ? "Move in tomorrow." : "Ready to move in: check in at the housing office.";
}

function Notices({ from }: { from: string }) {
  const [all, setAll] = useState(false);
  const news = useApi(() => api.v1.announcements.get({ query: { pageSize: 10 } }), []);
  const list = news.data?.data ?? [];
  return (
    <section id="notices" className="card notices">
      <h2>Notices from {from}</h2>
      <ErrorBox error={news.error} />
      {news.loading && <p>Loading…</p>}
      {news.data && !list.length && <p>No notices right now.</p>}
      {(all ? list : list.slice(0, 3)).map((a) => (
        <article key={a.id}>
          <span>{date(a.createdAt)}</span>
          <strong>{a.title}</strong>
          <p>{a.body}</p>
        </article>
      ))}
      {list.length > 3 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
    </section>
  );
}

function StudentStay({ name, university }: { name: string; university: string }) {
  const router = useRouter();
  const profile = useApi(() => api.v1.me["student-profile"].get(), []);
  const applications = useApi(() => api.v1.applications.mine.get(), []);
  const offers = useApi(() => api.v1.offers.mine.get({ query: {} }), []);
  const bookings = useApi(() => api.v1.bookings.mine.get(), []);
  const invoices = useApi(myInvoices, []);
  const answering = useAction();

  const p = profile.data?.data;
  const apps = (applications.data?.data ?? []).filter((a) => a.status !== "withdrawn");
  const offerList = offers.data?.data ?? [];
  const bookingList = bookings.data?.data ?? [];
  const loaded = !!(applications.data && offers.data && bookings.data);

  const pending = offerList.filter((o) => o.status === "pending");
  // The room they live in first, then ones they're about to
  const live = ["checked_in", "confirmed", "pending_payment"].flatMap((status) => bookingList.filter((b) => b.status === status));
  const past = bookingList.filter((b) => b.status === "checked_out" || b.status === "cancelled");
  const missed = offerList.filter((o) => o.status === "declined" || o.status === "expired");
  // An application whose stay is over is finished, though its status stays "approved"
  const finished = new Set(offerList.filter((o) => past.some((b) => b.id === o.bookingId && b.status === "checked_out")).map((o) => o.applicationId));
  const app = apps.find((a) => !finished.has(a.id));
  const booking = live[0];

  /** How many of STEPS are behind the student, and what to tell them now. */
  function progress(): [step: number, message: string] {
    if (pending.length) return [2, "Good news — the housing office has offered you a room."];
    if (booking?.status === "checked_in") return [5, `You're living in room ${booking.room.number}, ${booking.room.property.name}.`];
    if (booking?.status === "confirmed") return [3, "Your place is confirmed."];
    if (booking) return [3, "Your room is booked. Pay your first bill to confirm it."];
    if (app?.status === "approved") return [1, "You're approved. Your room offer will show up here."];
    if (app?.status === "submitted" || app?.status === "under_review") return [1, "The housing office is looking at your application."];
    if (app?.status === "rejected") return [1, "Your application wasn't approved. Contact the housing office to ask why."];
    if (app?.status === "draft") return [0, "Your application is a draft. Submit it to be considered for a room."];
    if (finished.size) return [5, "Your stay has ended. You can apply again for the next one."];
    return [0, "Apply for a room to get started."];
  }
  const [step, message] = progress();

  /** Accepting goes on to payment, if there's anything to pay. Otherwise reloads what the answer changes. */
  const answer = (id: string, accept: boolean) =>
    answering.run(async () => {
      if (accept) {
        const { data } = await call(api.v1.offers({ id }).accept.post());
        if (data.invoice) return router.push(`/pay/${data.invoice.id}`);
      } else await call(api.v1.offers({ id }).decline.post());
      for (const list of [offers, bookings, applications, invoices]) list.reload();
      return accept ? "Offer accepted. Your room is confirmed." : "Offer declined.";
    });

  return (
    <main className="wrap page stay">
      <div className="stack" style={{ ["--gap" as string]: "6px" }}>
        <h1>Hi {name}</h1>
        <p className="muted">{loaded ? message : "\u00a0"}</p>
      </div>

      <ol className="progress" aria-label="Your progress">
        {STEPS.map((s, i) => (
          <li key={s} data-done={(loaded && i < step) || undefined} aria-current={loaded && i === step - 1 ? "step" : undefined}>
            {s}{loaded && i < step && <span className="sr-only"> (done)</span>}
          </li>
        ))}
      </ol>

      {profile.data && !p && (
        <div className="alert info">Your student profile is empty. <Link href="/apply">Fill it in</Link> so the housing office can verify you.</div>
      )}

      <div className="split" style={{ ["--aside" as string]: "320px", ["--split-gap" as string]: "24px" }}>
        <div className="stack" style={{ ["--gap" as string]: "24px" }}>
          <ErrorBox error={applications.error ?? offers.error ?? bookings.error ?? answering.error} />
          <Done message={answering.done} />

          {pending.map((o) => {
            const { depositSen, reservationFeeSen, paymentDueDays } = o.window;
            const fees = [reservationFeeSen && `${rm(reservationFeeSen)} reservation fee`, depositSen && `${rm(depositSen)} refundable deposit`].filter(Boolean).join(" and ");
            return (
              <RoomCard
                key={o.id}
                offer
                room={o.room}
                eyebrow="You have a room offer"
                badge={<span className="badge accent" title={`Answer by ${dateTime(o.expiresAt)}`}>Expires in {timeLeft(o.expiresAt)}</span>}
                dates={`${date(o.window.tenancyStart)} – ${date(o.window.tenancyEnd)}`}
                price={rm(o.room.priceSen)}
              >
                <p className="muted">
                  Accepting books the room.
                  {fees && ` You'll then have ${paymentDueDays} ${paymentDueDays === 1 ? "day" : "days"} to pay the ${fees}.`}
                </p>
                <div className="row" style={{ ["--gap" as string]: "10px" }}>
                  <button className="btn primary" disabled={answering.busy} onClick={() => answer(o.id, true)}>Accept offer</button>
                  <button className="btn" disabled={answering.busy} onClick={() => { if (confirm("Decline this room? The housing office may offer you another one.")) answer(o.id, false); }}>Decline</button>
                </div>
              </RoomCard>
            );
          })}

          {live.map((b) => (
            <RoomCard
              key={b.id}
              room={b.room}
              eyebrow={b.status === "checked_in" ? "Your room" : "Your booking"}
              badge={<StatusBadge value={b.status} />}
              dates={`${date(b.startDate)} – ${date(b.endDate)}`}
              price={rm(b.rentSen)}
            >
              {b.status === "pending_payment" && b.invoice ? (
                <p className="muted">
                  Pay <strong>{rm(b.invoice.balanceSen)}</strong> by <strong>{date(b.invoice.dueOn)}</strong> to confirm your place.
                  {b.invoice.status === "unpaid" && " If nothing is paid by then, your booking is cancelled."}
                </p>
              ) : (
                <p className="muted">{moveIn(b)}</p>
              )}
              <div className="row" style={{ ["--gap" as string]: "10px" }}>
                {b.status === "pending_payment" && b.invoice && <Link className="btn primary" href={`/pay/${b.invoice.id}`}>Pay now</Link>}
                <Link className="btn" href={`/residences/${b.room.property.id}`}>See the residence</Link>
              </div>
            </RoomCard>
          ))}

          {loaded && !pending.length && !live.length && (
            <section className="card row between">
              <div className="stack grow" style={{ ["--gap" as string]: "6px" }}>
                <h2>{app ? `Your application · ${app.window.name}` : "No room yet"}</h2>
                <p className="muted small">
                  {app
                    ? app.preferences.map((x) => `${x.property.name} (${x.roomType.name})`).join(", ") || "No choices yet"
                    : "Choose the residences you'd like and the housing office will offer you a room."}
                </p>
              </div>
              <Link className={app ? "btn" : "btn primary"} href="/apply">{app ? "View application" : "Apply for a room"}</Link>
            </section>
          )}

          <Bills invoices={invoices} nextRentOn={live.find((b) => b.status !== "pending_payment")?.nextRentOn} />

          <section id="repairs" className="card stack">
            <div className="row between">
              <h2>Repairs</h2>
              <button className="btn" disabled aria-describedby="repairs-note">Report an issue</button>
            </div>
            <p id="repairs-note" className="muted small">Reporting repairs here is coming soon. For now, tell the housing office about anything broken in your room.</p>
          </section>

          {past.length + missed.length > 0 && (
            <section className="card stack">
              <h2>Earlier</h2>
              {past.map((b) => (
                <div key={b.id} className="row between small">
                  <span className="grow">
                    Room {b.room.number}, {b.room.property.name} · {date(b.startDate)} – {date(b.endDate)}
                    {b.cancelReason && <span className="muted"> · {b.cancelReason}</span>}
                  </span>
                  <StatusBadge value={b.status} />
                </div>
              ))}
              {missed.map((o) => (
                <div key={o.id} className="row between small">
                  <span className="grow">Offer of room {o.room.number}, {o.room.property.name}</span>
                  <StatusBadge value={o.status} />
                </div>
              ))}
            </section>
          )}
        </div>

        <aside className="stack" style={{ ["--gap" as string]: "20px" }}>
          <Notices from={university} />
          <section className="card documents">
            <h2>Your documents</h2>
            <div>
              <span>Tenancy contract</span>
              <span className="muted">{live.length ? "Coming soon" : "After you accept"}</span>
            </div>
            {apps.map((a) => (
              <div key={a.id}>
                <Link href="/apply">Application · {a.window.name}</Link>
                <span className="muted">{label(a.status)}</span>
              </div>
            ))}
            {profile.data && (
              <div>
                <span>ID document</span>
                {p?.idDocumentUrl ? <a href={p.idDocumentUrl} target="_blank" rel="noreferrer">View</a> : <span className="muted">Not uploaded</span>}
              </div>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

export default function MyStayPage() {
  const s = useSession();
  if (s.loading) return <main className="wrap page"><Loading /></main>;
  if (!s.user) return <main className="wrap page"><Gate need="signin" /></main>;

  const name = s.user.name.split(" ")[0]!;
  if (s.role === "student") return <StudentStay name={name} university={s.current!.name} />;
  return (
    <main className="wrap page stay">
      <div className="stack" style={{ ["--gap" as string]: "6px" }}>
        <h1>Hi {name}</h1>
        <p className="muted">{s.isStaff ? <>Students see their room and bills here. Your work is in the <Link href="/staff">staff console</Link>.</> : "You're not a member of a university yet."}</p>
      </div>
      {s.current && <div style={{ maxWidth: 560 }}><Notices from={s.current.name} /></div>}
    </main>
  );
}
