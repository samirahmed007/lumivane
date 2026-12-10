import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Shell } from "@/components/Shell";
import { THEME_BOOTSTRAP } from "@/lib/theme";

export const metadata: Metadata = {
  title: { default: "Lumivane — AI Gateway & Agent Studio", template: "%s · Lumivane" },
  description: "Multi-provider AI router, premium Playground with agentic workspace, MCP client, skills and Media Studio. Built by Samir Uddin Ahmed.",
  applicationName: "Lumivane",
  authors: [{ name: "Samir Uddin Ahmed" }],
  creator: "Samir Uddin Ahmed",
  appleWebApp: { capable: true, title: "Lumivane", statusBarStyle: "black-translucent" },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#090a0f",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* apply the saved theme before first paint — no flash of the wrong theme */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
