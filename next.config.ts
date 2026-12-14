import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No Next.js badge in the corner of the timer while running the dev server. Errors still show.
  devIndicators: false,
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
