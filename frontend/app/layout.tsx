import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { SessionProvider } from "@/lib/session";
import "./globals.css";

/** The site's public address, for absolute links in social previews. Read at build time. */
const SITE_URL = process.env.SITE_URL;

export const metadata: Metadata = {
  ...(SITE_URL && { metadataBase: new URL(SITE_URL) }),
  title: { default: "MyHostel", template: "%s · MyHostel" },
  description: "Student housing: find a room, apply, and manage your stay.",
  applicationName: "MyHostel",
  openGraph: { siteName: "MyHostel", type: "website" },
};

export const viewport: Viewport = {
  themeColor: "#a8380a",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap"
        />
      </head>
      <body>
        <SessionProvider>
          <Header />
          {children}
        </SessionProvider>
      </body>
    </html>
  );
}
