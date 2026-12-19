"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ResidenceMap } from "@/components/residence-map";
import { SearchBar } from "@/components/search-bar";
import { ErrorBox, Gate, Loading, Pager, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

function Results() {
  const s = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const campus = params.get("campus") ?? "";
  const ownershipType = params.get("ownershipType") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "name";
  const page = Number(params.get("page") ?? 1);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    router.replace(`${pathname}?${next}`);
  };

  const [hovered, setHovered] = useState<string>();
  const signedIn = !!s.current;
  const list = useApi(
    () =>
      signedIn
        ? api.v1.properties.get({
            query: {
              q: q || undefined,
              campus: campus || undefined,
              ownershipType: (ownershipType || undefined) as "owned" | "leased" | undefined,
              status: (status || undefined) as "active" | "inactive" | undefined,
              sort,
              page,
              pageSize: 10,
            },
          })
        : null,
    [signedIn, q, campus, ownershipType, status, sort, page],
  );

  if (s.loading) return <Loading />;
  if (!signedIn) return <Gate need="signin" />;

  return (
    <div className="stack" style={{ ["--gap" as string]: "24px" }}>
      <SearchBar
        key={`${q}|${campus}|${ownershipType}`}
        size="md"
        initial={{ q, campus, ownershipType }}
        onSearch={(v) => {
          const next = new URLSearchParams(params);
          for (const k of ["q", "campus", "ownershipType", "page"] as const) next.delete(k);
          for (const [k, val] of Object.entries(v)) if (val) next.set(k, val);
          router.replace(`${pathname}?${next}`);
        }}
      />

      <div className="row between" style={{ ["--gap" as string]: "12px" }}>
        <h1 style={{ fontSize: 30 }}>
          {list.data ? `${list.data.page.total} residence${list.data.page.total === 1 ? "" : "s"}` : "Residences"} at {s.current?.name}
        </h1>
        <div className="row" style={{ ["--gap" as string]: "8px" }}>
          {s.isStaff &&
            [["", "Any status"], ["active", "Active"], ["inactive", "Inactive"]].map(([v, l]) => (
              <button key={`s${v}`} className="chip" aria-pressed={status === v} onClick={() => set("status", v!)}>{l}</button>
            ))}
          {(q || campus || ownershipType) && (
            <button className="chip" onClick={() => router.replace(pathname)}>Clear search</button>
          )}
          <label className="small row" style={{ ["--gap" as string]: "8px", fontWeight: 600 }}>
            Sort
            <select className="input sm" style={{ width: "auto" }} value={sort} onChange={(e) => set("sort", e.target.value)}>
              <option value="name">Name A–Z</option>
              <option value="-name">Name Z–A</option>
              <option value="-createdAt">Newest</option>
            </select>
          </label>
        </div>
      </div>
      <ErrorBox error={list.error} />
      {list.loading && <Loading />}
      {list.data?.data.length === 0 && (
        <div className="card stack" style={{ ["--gap" as string]: "8px", textAlign: "center", padding: 40 }}>
          <strong style={{ fontSize: 18 }}>No residences match</strong>
          <span className="muted">Try a shorter name, another campus, or clear the search.</span>
        </div>
      )}

      <div className="search-layout">
      <div className="stack" style={{ ["--gap" as string]: "16px" }}>
      {list.data?.data.map((p) => (
        <article key={p.id} className="card" onMouseEnter={() => setHovered(p.id)} onMouseLeave={() => setHovered(undefined)}
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 240px) 1fr", gap: 20, padding: 14, borderColor: hovered === p.id ? "var(--accent)" : undefined }}>
          {p.coverPhotoUrl ? <img className="photo" src={p.coverPhotoUrl} alt="" /> : <div className="photo">No photo yet</div>}
          <div className="stack" style={{ ["--gap" as string]: "10px", padding: "8px 8px 8px 0" }}>
            <span className="small muted">
              {p.ownershipType === "owned" ? "On campus" : "Off campus · head-leased"}
              {p.campus ? ` · ${p.campus}` : ""}
            </span>
            <Link href={`/residences/${p.id}`} style={{ fontSize: 21, fontWeight: 700, color: "var(--ink)", textDecoration: "none" }}>{p.name}</Link>
            <span className="small muted">{p.address}</span>
            <div className="row" style={{ ["--gap" as string]: "6px" }}>
              {p.status !== "active" && <StatusBadge value={p.status} />}
              {p.amenities.map((a) => <span key={a} className="badge">{a}</span>)}
            </div>
            {p.manager && <span className="small muted">Managed by {(p.manager as { name?: string }).name}</span>}
            <div><Link className="btn primary sm" href={`/residences/${p.id}`}>View rooms</Link></div>
          </div>
        </article>
      ))}
      <Pager page={list.data?.page} onPage={(n) => set("page", String(n))} />
      </div>
      <aside aria-label="Map">
        <ResidenceMap
          height="calc(100vh - 140px)"
          zoom={14}
          highlight={hovered}
          pins={list.data?.data.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, sub: p.address, href: `/residences/${p.id}` })) ?? []}
        />
      </aside>
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <main className="wrap page">
      <Suspense>
        <Results />
      </Suspense>
    </main>
  );
}
