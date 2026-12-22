"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { Gate, Loading } from "@/components/ui";
import { useSession } from "@/lib/session";

const LINKS = [
  ["/staff/windows", "Application windows", true],
  ["/staff/applications", "Applications", true],
  ["/staff/bookings", "Bookings", false],
  ["/staff/invoices", "Invoices", false],
  ["/staff/repairs", "Repairs", false],
  ["/staff/students", "Students", true],
  ["/staff/members", "Staff", true],
  ["/staff/properties", "Properties", false],
  ["/staff/room-types", "Room types", false],
  ["/staff/rooms", "Rooms", false],
  ["/staff/announcements", "Announcements", false],
  ["/staff/audit", "Audit log", true],
] as const;

export default function StaffLayout({ children }: { children: ReactNode }) {
  const s = useSession();
  const path = usePathname();
  // On small screens the links are one scrolling line: keep the current one in view
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = side.current;
    const link = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && link) nav.scrollLeft = link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
  }, [path, s.loading]);
  if (s.loading) return <main className="wrap page"><Loading /></main>;
  if (!s.isStaff) return <main className="wrap page"><Gate need="staff" /></main>;

  return (
    <div className="wrap console">
      <nav ref={side} className="side" aria-label="Staff console">
        {LINKS.map(([href, text, adminOnly]) => (
          <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined} title={adminOnly ? "uni_admin only" : undefined}>
            {text}
            {adminOnly && !s.isAdmin ? <span className="small muted"> · admin</span> : null}
          </Link>
        ))}
      </nav>
      <main className="stack" style={{ ["--gap" as string]: "24px", minWidth: 0 }}>{children}</main>
    </div>
  );
}
