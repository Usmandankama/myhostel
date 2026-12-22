"use client";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, Marker } from "leaflet";
import { useEffect, useRef } from "react";
import { distance, nearbyGroup, type NearbyPlace } from "@/components/nearby";

export interface MapPin {
  id: string;
  lat: number | null;
  lng: number | null;
  label: string;
  href?: string;
  sub?: string;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/**
 * OpenStreetMap with a dot per residence; hover a dot for its name, click it for a link.
 * `highlight` marks one residence (and shows its name) without rebuilding the map.
 * `nearby` adds smaller dots for places around it; they don't change what the map zooms to.
 */
export function ResidenceMap({ pins, nearby = [], height = 420, zoom = 15, highlight }: { pins: MapPin[]; nearby?: NearbyPlace[]; height?: number | string; zoom?: number; highlight?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const placed = pins.filter((p) => p.lat !== null && p.lng !== null);
  const pinsKey = placed.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");
  const nearbyKey = nearby.map((p) => `${p.kind}:${p.lat},${p.lng}`).join("|");
  const single = placed.length === 1;

  // Build the map and its markers when the set of residences changes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current) return;
      map.current?.remove();
      markers.current.clear();
      const m = L.map(box.current, { scrollWheelZoom: false });
      map.current = m;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);

      // Fit the main cluster: pins within ~50 km of the median one. A residence in another city
      // would otherwise zoom out to the whole country; it is still there when panning.
      const midLat = median(placed.map((p) => p.lat!));
      const midLng = median(placed.map((p) => p.lng!));
      const near = (p: MapPin) => Math.abs(p.lat! - midLat) < 0.45 && Math.abs(p.lng! - midLng) < 0.45;
      const bounds = L.latLngBounds([]);

      for (const p of placed) {
        const marker = L.marker([p.lat!, p.lng!], {
          icon: L.divIcon({ className: "", html: '<span class="map-dot"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
          title: p.label,
        }).addTo(m);
        marker.bindTooltip(escape(p.label), { direction: "top", offset: [0, -10], className: "map-tip" });
        marker.bindPopup(
          `<strong>${escape(p.label)}</strong>${p.sub ? `<br>${escape(p.sub)}` : ""}${p.href ? `<br><a href="${escape(p.href)}">View residence</a>` : ""}`,
        );
        markers.current.set(p.id, marker);
        if (near(p)) bounds.extend([p.lat!, p.lng!]);
      }

      for (const p of nearby) {
        L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: "", html: `<span class="near-dot ${nearbyGroup(p.kind)}"></span>`, iconSize: [14, 14], iconAnchor: [7, 7] }),
          alt: p.name,
          zIndexOffset: -500,
        })
          .addTo(m)
          .bindTooltip(`${escape(p.name)} · ${distance(p.distanceM)}`, { direction: "top", offset: [0, -8], className: "map-tip" });
      }

      const inView = placed.filter(near).length;
      if (inView === 1) m.setView(bounds.getCenter(), zoom);
      else if (inView > 1) m.fitBounds(bounds, { padding: [56, 56], maxZoom: zoom });
      else m.setView([1.559, 103.637], 13);
      paint(highlight);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsKey, nearbyKey]);

  // Restyle on hover without touching the view
  function paint(on: string | undefined) {
    for (const [id, marker] of markers.current) {
      const lit = id === on;
      marker.getElement()?.querySelector(".map-dot")?.classList.toggle("on", lit);
      marker.setZIndexOffset(lit ? 1000 : 0);
      if (lit || single) marker.openTooltip();
      else marker.closeTooltip();
      marker.getTooltip()?.getElement()?.classList.toggle("on", lit);
    }
  }
  useEffect(() => paint(highlight));

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return <div ref={box} style={{ height, width: "100%", borderRadius: 20, overflow: "hidden", border: "1px solid var(--line)", background: "var(--muted)", zIndex: 0 }} />;
}
