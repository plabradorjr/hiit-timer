import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No Next.js badge in the corner of the timer while running the dev server. Errors still show.
  devIndicators: false,
  // Let a phone on the home network use the dev server at the Mac's network address (http://192.168.x.x:3200).
  // Next.js blocks dev resources for any other hostname. Each * is one part of the address, so this covers
  // whatever address the router hands out. Dev only: a production build ignores it.
  allowedDevOrigins: ["192.168.*.*"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
