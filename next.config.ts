import type { NextConfig } from "next";

/**
 * Cache Components is intentionally NOT enabled: every page in this app is per-user
 * and shows order state that changes every few seconds, so all rendering is
 * request-time. See docs/ARCHITECTURE.md ("Rendering strategy").
 */
const nextConfig: NextConfig = {
  poweredByHeader: false,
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
