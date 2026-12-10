import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep trailing slashes intact so the workspace preview proxy (/api/proxy/<port>/) resolves relative URLs correctly.
  skipTrailingSlashRedirect: true,
  poweredByHeader: false,
  // Allow the dev server to serve the app from localhost / 127.0.0.1 / LAN IP
  // (otherwise the HMR socket and cross-origin dev requests are blocked).
  allowedDevOrigins: ["localhost", "127.0.0.1", "0.0.0.0", "192.168.1.120"],
  serverExternalPackages: ["adm-zip", "@modelcontextprotocol/sdk", "pg", "@vercel/blob"],
  // Publishing (LUMIVANE_PUBLISH=1): a self-contained server built into its own folder, so it can be built while
  // the dev server runs and uploaded without the full node_modules. A normal `npm run build` is unchanged.
  ...(process.env.LUMIVANE_PUBLISH ? { output: "standalone" as const, distDir: ".next-prod" } : {}),
};

export default nextConfig;
