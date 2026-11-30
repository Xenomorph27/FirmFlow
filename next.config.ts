import type { NextConfig } from "next";

// Cache Components is deliberately off: this is a logged-in app where every
// page reads the session, and Cache Components keeps old routes mounted.
const nextConfig: NextConfig = {
  // Parsing libraries load their own workers and native code; keep them out of the bundle.
  serverExternalPackages: ["unpdf", "mammoth", "exceljs"],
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
