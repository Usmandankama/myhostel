"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Facilities } from "@/components/facilities";
import { Loading, Logo } from "@/components/ui";
import { api } from "@/lib/api";
import type { ListedProperty, ListedRoomType, PropertyList, RoomTypeList } from "@/lib/listing";
import { perPeriod, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { SearchBar, searchQuery } from "@/components/search-bar";

/** Set NEXT_PUBLIC_API_DOCS_URL when building for a server (it is baked in at build time). */
const API_DOCS_URL = process.env.NEXT_PUBLIC_API_DOCS_URL ?? "http://localhost:4000/openapi";

const STEPS = [
  ["Apply in the window", "Rank your residences and room types once. No payment to apply."],
  ["Get a room offer", "The housing office offers you a specific room. Accept within 48 hours."],
  ["Sign and pay", "E-sign your tenancy contract, then pay the reservation fee and deposit online."],
  ["Move in", "Bills, notices and repair requests live in My stay for the whole tenancy."],
];

const PERKS = [
  ["Fix-it requests", "Report a broken fan with a photo and follow every update until it's fixed."],
  ["Bills in one place", "Invoices, receipts and refunds — pay by FPX or card."],
  ["Residence notices", "Water cuts, events and inspections from your block's office."],
  ["Your contract", "The signed PDF, always there when you need it."],
];

export default function Home() {
  const router = useRouter();
  const s = useSession();
  // Staff see their university as staff; students see their own university; visitors see every university
  const staff = s.isStaff;
  const university = s.role === "student" ? s.current?.universityId : undefined;
  const props = useApi<PropertyList>(
    () =>
      s.loading
        ? null
        : staff
          ? api.v1.properties.get({ query: { pageSize: 3 } })
          : api.v1.public.properties.get({ query: { pageSize: 3, university } }),
    [s.loading, staff, university],
  );
  const residences = props.data?.data as ListedProperty[] | undefined;
  const cover = residences?.find((p) => p.coverPhotoUrl)?.coverPhotoUrl;
  const types = useApi<RoomTypeList>(
    () =>
      s.loading
        ? null
        : staff
          ? api.v1["room-types"].get({ query: { pageSize: 8, sort: "basePriceSen" } })
          : api.v1.public["room-types"].get({ query: { pageSize: 8, sort: "basePriceSen", university } }),
    [s.loading, staff, university],
  );
  const typeCards = (types.data?.data as ListedRoomType[] | undefined)?.map((t) => ({
    ...t,
    university: "university" in t ? t.university : undefined,
  }));

  return (
    <main>
      <section className="wrap hero">
        <div className="stack" style={{ ["--gap" as string]: "24px" }}>
          <div><span className="badge accent">{s.current ? `${s.current.name} student housing` : "Applications open soon"}</span></div>
          <h1 style={{ fontSize: "clamp(36px, 5.4vw, 64px)", lineHeight: 1.04, letterSpacing: "-0.03em", textWrap: "balance" }}>
            Your room near campus, sorted before semester starts.
          </h1>
          <p style={{ fontSize: "clamp(17px, 2vw, 19px)", lineHeight: 1.6, color: "var(--ink-2)", maxWidth: 540 }}>
            Browse university-approved residences, apply once for the intake, then accept your offer, sign your contract and pay — all in one place.
          </p>
        </div>
        <div className="hero-art">
          {cover ? <img className="photo" src={cover} alt="" /> : <div className="photo">Residence photo</div>}
          <div className="float-card" aria-hidden="true">
            <span className="tick">
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <span className="stack" style={{ ["--gap" as string]: "2px" }}>
              <strong style={{ fontSize: 15 }}>Offer accepted</strong>
              <span className="small muted">Single en-suite · Block B</span>
            </span>
          </div>
        </div>
      </section>

      <section className="wrap stack" style={{ ["--gap" as string]: "18px", paddingTop: 8 }}>
        <SearchBar onSearch={(v) => router.push(`/search?${searchQuery(v)}`)} />
        <ul className="hero-facts">
          <li><strong>Applying</strong> free — no payment until you accept</li>
          <li><strong>Offers</strong> held for you for 48 hours</li>
          <li><strong>Paying</strong> online by FPX or card</li>
        </ul>
      </section>

      <section className="wrap stack" style={{ paddingTop: 72, ["--gap" as string]: "24px" }}>
        <h2 className="section-title">Browse by room type</h2>
        {types.loading ? (
          <Loading />
        ) : !typeCards?.length ? (
          <p className="muted">No rooms on offer yet. Room types and prices are set by each university.</p>
        ) : (
          <div className="grid" style={{ ["--min" as string]: "240px" }}>
            {typeCards.map((t) => (
              <Link key={t.id} href={t.university ? `/search?university=${t.university.id}` : "/search"} className="card stack" style={{ textDecoration: "none", color: "var(--ink)", ["--gap" as string]: "10px" }}>
                <strong style={{ fontSize: 17 }}>{t.name}</strong>
                <span className="small muted">
                  {t.university && !university ? `${t.university.name} · ` : ""}Sleeps {t.capacity} · {t.roomCount} rooms
                </span>
                <span className="small" style={{ fontWeight: 600 }}>from {rm(t.basePriceSen)} {perPeriod(t.billingPeriod)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {(props.loading || !!residences?.length) && (
        <section className="wrap stack" style={{ paddingTop: 72, ["--gap" as string]: "24px" }}>
          <div className="row between">
            <h2 className="section-title">Residences</h2>
            <Link href="/search" style={{ fontWeight: 600 }}>See all</Link>
          </div>
          {props.loading ? (
            <Loading />
          ) : (
            <div className="grid" style={{ ["--min" as string]: "320px", ["--gap" as string]: "28px" }}>
              {residences?.map((p) => (
                <Link key={p.id} href={`/residences/${p.id}`} className="stack" style={{ textDecoration: "none", color: "var(--ink)", ["--gap" as string]: "12px" }}>
                  {p.coverPhotoUrl ? <img className="photo" src={p.coverPhotoUrl} alt="" /> : <div className="photo">No photo yet</div>}
                  <div className="row between"><strong style={{ fontSize: 17 }}>{p.name}</strong><span className="small muted">{p.ownershipType === "owned" ? "On campus" : "Off campus"}</span></div>
                  <span className="small muted">{p.address}</span>
                  <Facilities items={p.amenities} />
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="wrap stack" style={{ paddingTop: 88, ["--gap" as string]: "28px" }}>
        <h2 className="section-title">From application to keys in four steps</h2>
        <ol className="steps">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="card stack step" style={{ ["--gap" as string]: "10px" }}>
              <span style={{ fontWeight: 700, fontSize: 44, color: "var(--accent)", lineHeight: 1 }}>{i + 1}</span>
              <strong style={{ fontSize: 18 }}>{title}</strong>
              <span style={{ fontSize: 15, lineHeight: 1.55, color: "var(--ink-2)" }}>{text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="wrap" style={{ paddingTop: 96 }}>
        <div className="dark-band">
          <div className="stack" style={{ ["--gap" as string]: "22px", alignItems: "flex-start" }}>
            <h2 style={{ fontSize: "clamp(34px, 4.2vw, 54px)", lineHeight: 1.05, letterSpacing: "-0.035em" }}>More than a bed. A place that runs itself.</h2>
            <p style={{ fontSize: 18, lineHeight: 1.6, color: "#d6d3d1", maxWidth: 460 }}>
              Once you move in, everything about your stay is one tap away — no queue at the office.
            </p>
            <Link className="btn light" href="/my-stay" style={{ minHeight: 52, padding: "0 26px", fontSize: 16 }}>See My stay</Link>
          </div>
          <div className="dark-tiles">
            {PERKS.map(([title, text]) => (
              <div key={title} className="dark-tile">
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="wrap row between small muted" style={{ paddingTop: 64, paddingBottom: 48 }}>
        <Logo variant="mark" size={56} alt="MyHostel" />
        <span>Test frontend · <a href={API_DOCS_URL}>API docs</a></span>
      </footer>
    </main>
  );
}
