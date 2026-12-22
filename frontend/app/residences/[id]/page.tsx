"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FacilityIcon } from "@/components/facilities";
import { NearbyList } from "@/components/nearby";
import { ResidenceMap } from "@/components/residence-map";
import { TourDialog, TourIcon } from "@/components/tour-dialog";
import { ErrorBox, Loading, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { label, perPeriod, rm } from "@/lib/format";
import type { PropertyDetail } from "@/lib/listing";
import { withNext } from "@/lib/next-path";
import { useSession } from "@/lib/session";
import { tourGroups, useTour } from "@/lib/tour";
import { useApi } from "@/lib/use-api";

const GOOD_TO_KNOW = [
  "Offers must be accepted within 48 hours or the room goes to the next student.",
  "You sign the tenancy contract online after accepting, and can download it any time.",
];

type Photo = { id: string; url: string; caption: string };

function Lightbox({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const go = (d: number) => onIndex((index + d + photos.length) % photos.length);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = "";
    };
  });
  const p = photos[index]!;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Photos" onClick={onClose}>
      <button className="lb-close" aria-label="Close photos" onClick={onClose} autoFocus>✕</button>
      {photos.length > 1 && <button className="lb-nav prev" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); go(-1); }}>‹</button>}
      <figure onClick={(e) => e.stopPropagation()}>
        <img src={p.url} alt={p.caption} />
        <figcaption>{p.caption || " "}<span>{index + 1} / {photos.length}</span></figcaption>
      </figure>
      {photos.length > 1 && <button className="lb-nav next" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); go(1); }}>›</button>}
    </div>
  );
}

export default function ResidencePage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  // Staff load it as staff (inactive residences, Manage); everyone else sees the public page
  const staff = s.isStaff;
  const res = useApi<PropertyDetail>(
    () => (s.loading ? null : staff ? api.v1.properties({ id }).get() : api.v1.public.properties({ id }).get()),
    [s.loading, staff, id],
  );
  const [picked, setPicked] = useState<string>();
  const [viewing, setViewing] = useState<number>();
  const [saved, setSaved] = useState(false);
  const [shared, setShared] = useState(false);

  const groups = useMemo(() => tourGroups(res.data?.data), [res.data]);
  const scenes = useMemo(() => groups.flatMap((g) => g.scenes), [groups]);
  const tour = useTour(scenes, async () => {
    const fresh = staff ? await call(api.v1.properties({ id }).get()) : await call(api.v1.public.properties({ id }).get());
    return tourGroups(fresh.data).flatMap((g) => g.scenes);
  });

  useEffect(() => setSaved(localStorage.getItem(`saved:${id}`) === "1"), [id]);

  if (s.loading) return <main className="wrap page"><Loading /></main>;

  const p = res.data?.data;
  const status = p && "status" in p ? p.status : "active";
  const university = p && "university" in p ? p.university : s.current ? { id: s.current.universityId, name: s.current.name } : undefined;
  const ownUniversity = !!university && university.id === s.current?.universityId;
  const here = `/residences/${id}`;
  const open = p?.roomTypes.filter((t) => t.availableRooms > 0) ?? [];
  const pick = p?.roomTypes.find((t) => t.id === picked) ?? open[0] ?? p?.roomTypes[0];
  const photos: Photo[] = p?.media.filter((m) => m.kind === "photo") ?? [];
  const totalRooms = p?.blocks.reduce((n, b) => n + b.roomCount, 0) ?? 0;
  const freeRooms = p?.roomTypes.reduce((n, t) => n + t.availableRooms, 0) ?? 0;
  const manager = p && "manager" in p ? (p.manager as { name?: string } | null)?.name : undefined;

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: p?.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
      }
    } catch {
      /* closed the share sheet */
    }
  }
  function toggleSave() {
    const next = !saved;
    setSaved(next);
    if (next) localStorage.setItem(`saved:${id}`, "1");
    else localStorage.removeItem(`saved:${id}`);
  }

  return (
    <main className="wrap page stack" style={{ ["--gap" as string]: "24px", paddingTop: 28 }}>
      <nav aria-label="Breadcrumb" className="small row" style={{ ["--gap" as string]: "8px" }}>
        <Link href={university ? `/search?university=${university.id}` : "/search"} style={{ fontWeight: 500 }}>
          Residences{university ? ` at ${university.name}` : ""}
        </Link>
        <span aria-hidden="true" className="muted">/</span>
        <span className="muted">{p?.name ?? "…"}</span>
      </nav>
      <ErrorBox error={res.error} />
      {res.loading && <Loading />}
      {p && (
        <>
          <div className="row between" style={{ alignItems: "flex-end" }}>
            <div className="stack" style={{ ["--gap" as string]: "8px" }}>
              <div className="row" style={{ ["--gap" as string]: "10px" }}>
                <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)" }}>{p.name}</h1>
                {status !== "active" && <StatusBadge value={status} />}
              </div>
              <span className="muted">
                {p.ownershipType === "owned" ? "On campus" : "Off campus"}
                {p.campus ? ` · ${p.campus}` : ""} · {p.address} · Run by {manager ?? `${university?.name ?? "the university"} Housing Office`}
              </span>
            </div>
            <div className="row" style={{ ["--gap" as string]: "8px" }}>
              {s.isStaff && <Link className="btn sm" href={`/staff/properties/${p.id}`}>Manage</Link>}
              <button className="btn sm" onClick={share} aria-live="polite">{shared ? "Link copied" : "Share"}</button>
              <button className="btn sm" onClick={toggleSave} aria-pressed={saved} title="Saved on this device" style={saved ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}>
                <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17s-6.5-4-6.5-8.5A3.5 3.5 0 0110 6a3.5 3.5 0 016.5 2.5C16.5 13 10 17 10 17z" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
                {saved ? "Saved" : "Save"}
              </button>
            </div>
          </div>

          <div className={`gallery n${Math.min(photos.length, 5)}`}>
            {photos.length === 0 && <div className="photo">No photos yet</div>}
            {photos.slice(0, 5).map((m, i) => (
              <button key={m.id} className="gallery-item" onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1}${m.caption ? `: ${m.caption}` : ""}`}>
                <img src={m.url} alt={m.caption} />
              </button>
            ))}
            {photos.length > 1 && (
              <button className="btn sm light gallery-all" onClick={() => setViewing(0)}>
                Show all {photos.length} photos
              </button>
            )}
            {scenes[0] && (
              <button className="btn sm light gallery-tour" onClick={() => tour.go(scenes[0]!.id)}>
                <TourIcon />
                360° tour
              </button>
            )}
          </div>
          {p.media.some((m) => m.kind === "video") && (
            <div className="row">
              {p.media.filter((m) => m.kind === "video").map((m) => <video key={m.id} src={m.url} controls style={{ width: "100%", maxWidth: 360, borderRadius: 14 }} />)}
            </div>
          )}

          <div className="detail-layout">
            <div className="stack" style={{ ["--gap" as string]: "40px" }}>
              <section className="facts">
                <div>
                  <span>Blocks</span>
                  <strong>{p.blocks.length ? p.blocks.map((b) => `${b.name} (${b.genderRestriction})`).join(" · ") : "—"}</strong>
                </div>
                <div>
                  <span>Rooms</span>
                  <strong>{freeRooms} free of {totalRooms}</strong>
                </div>
                <div>
                  <span>Type</span>
                  <strong>{p.ownershipType === "owned" ? "University owned" : "Head-leased"}</strong>
                </div>
              </section>

              <section className="stack" style={{ ["--gap" as string]: "12px" }}>
                <h2 className="detail-h">About this residence</h2>
                <p style={{ lineHeight: 1.7, color: "var(--ink-2)", whiteSpace: "pre-wrap", fontSize: 16 }}>{p.description || "No description yet."}</p>
              </section>

              <section className="stack" style={{ ["--gap" as string]: "14px" }}>
                <h2 className="detail-h">Room types</h2>
                <div className="table-box">
                  <table className="t rooms">
                    <thead><tr><th>Room type</th><th>Sleeps</th><th>Available</th><th className="end">Price</th></tr></thead>
                    <tbody>
                      {p.roomTypes.map((t) => (
                        <tr key={t.id} className={`clickable${pick?.id === t.id ? " selected" : ""}`} onClick={() => t.availableRooms > 0 && setPicked(t.id)}>
                          <th scope="row">
                            {t.name}
                            {t.panoramas[0] && (
                              <button className="btn sm" style={{ marginLeft: 10 }} aria-label={`Look around a ${t.name} room in 360°`} onClick={(e) => { e.stopPropagation(); tour.go(t.panoramas[0]!.id); }}>
                                <TourIcon size={14} />
                                360°
                              </button>
                            )}
                          </th>
                          <td data-label="Sleeps">{t.capacity === 1 ? "1 person" : `${t.capacity} people`}</td>
                          <td data-label="Available">{t.availableRooms === 0 ? <span className="badge bad">Full</span> : `${t.availableRooms} of ${t.rooms} rooms`}</td>
                          <td data-label="Price" className="end">
                            <strong>{t.priceFromSen === t.priceToSen ? rm(t.priceFromSen) : `${rm(t.priceFromSen)} – ${rm(t.priceToSen)}`}</strong>{" "}
                            <span className="muted small">{perPeriod(t.billingPeriod)}</span>
                          </td>
                        </tr>
                      ))}
                      {p.roomTypes.length === 0 && <tr><td colSpan={4} className="muted">No rooms on offer yet.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              {p.amenities.length > 0 && (
                <section className="stack" style={{ ["--gap" as string]: "16px" }}>
                  <h2 className="detail-h">What's included</h2>
                  <ul className="amenities">
                    {p.amenities.map((a) => <li key={a}><FacilityIcon label={a} />{a}</li>)}
                  </ul>
                </section>
              )}

              <section className="stack" style={{ ["--gap" as string]: "14px" }}>
                <h2 className="detail-h">Good to know before you apply</h2>
                <ul className="know">
                  {GOOD_TO_KNOW.map((t) => <li key={t}>{t}</li>)}
                </ul>
              </section>

              {p.lat !== null && p.lng !== null && (
                <section className="stack" id="location" style={{ ["--gap" as string]: "16px" }}>
                  <div className="row between">
                    <div className="stack" style={{ ["--gap" as string]: "4px" }}>
                      <h2 className="detail-h">Location</h2>
                      <span className="small muted">{p.address}</span>
                    </div>
                    <a className="btn sm" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">
                      Open in Google Maps
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2h6v6M10 2L3 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </a>
                  </div>
                  <ResidenceMap height="var(--map-h)" zoom={16} highlight={p.id} nearby={p.nearby} pins={[{ id: p.id, lat: p.lat, lng: p.lng, label: p.name, sub: p.address }]} />
                </section>
              )}

              {p.lat !== null && p.lng !== null && p.nearbyUpdatedAt && (
                <section className="stack" id="nearby" style={{ ["--gap" as string]: "16px" }}>
                  <h2 className="detail-h">What's nearby</h2>
                  <NearbyList places={p.nearby} from={{ lat: p.lat, lng: p.lng }} />
                </section>
              )}
            </div>

            <aside className="card book stack">
              {pick ? (
                <>
                  <div className="stack" style={{ ["--gap" as string]: "4px" }}>
                    <span className="small muted">{pick.name}{pick.priceFromSen === pick.priceToSen ? "" : " · from"}</span>
                    <span><strong style={{ fontSize: 30, letterSpacing: "-0.02em" }}>{rm(pick.priceFromSen)}</strong> <span className="muted">{perPeriod(pick.billingPeriod)}</span></span>
                  </div>
                  <fieldset className="stack options" style={{ ["--gap" as string]: "8px" }}>
                    <legend>Preferred room type</legend>
                    {p.roomTypes.map((t) => (
                      <label key={t.id} className="option" data-disabled={t.availableRooms === 0 || undefined}>
                        <input type="radio" name="roomType" value={t.id} checked={pick.id === t.id} disabled={t.availableRooms === 0} onChange={() => setPicked(t.id)} />
                        <span className="grow" style={{ fontWeight: 600 }}>{t.name}</span>
                        <span className="small muted">{t.availableRooms ? `${t.availableRooms} left` : "Full"}</span>
                      </label>
                    ))}
                  </fieldset>
                  {!s.user ? (
                    <>
                      <Link className="btn primary block" href={withNext("/login", here)}>Log in to apply</Link>
                      <span className="small muted" style={{ textAlign: "center" }}>
                        New here? <Link href={withNext("/register", here)}>Create a student account</Link>
                      </span>
                    </>
                  ) : s.role === "student" && ownUniversity ? (
                    pick.availableRooms > 0 ? (
                      <Link className="btn primary block" href={`/apply?property=${p.id}&roomType=${pick.id}`}>Apply for this residence</Link>
                    ) : (
                      <button className="btn primary block" disabled>No rooms left</button>
                    )
                  ) : s.role === "student" ? (
                    <div className="alert info small">This residence belongs to {university?.name}. You can apply to residences of {s.current?.name}.</div>
                  ) : (
                    <div className="alert info small">Students apply from here. You're signed in as {label(s.role ?? "guest")}.</div>
                  )}
                  <span className="small muted" style={{ textAlign: "center", lineHeight: 1.5 }}>
                    Applying is free. You pay the reservation fee only when you accept an offer.
                  </span>
                  <dl className="book-lines">
                    <div><dt>Sleeps</dt><dd>{pick.capacity}</dd></div>
                    <div><dt>Billed</dt><dd>{perPeriod(pick.billingPeriod).replace("/ ", "per ")}</dd></div>
                    <div><dt>Rooms left</dt><dd>{pick.availableRooms} of {pick.rooms}</dd></div>
                  </dl>
                </>
              ) : (
                <span className="muted">No room types on offer.</span>
              )}
            </aside>
          </div>
        </>
      )}
      {p && tour.current && <TourDialog title={p.name} groups={groups} current={tour.current} onGo={tour.go} onClose={tour.close} />}
      {viewing !== undefined && photos.length > 0 && (
        <Lightbox photos={photos} index={viewing} onIndex={setViewing} onClose={() => setViewing(undefined)} />
      )}
    </main>
  );
}
