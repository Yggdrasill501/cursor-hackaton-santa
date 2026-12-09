import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Env lives in a single .env at the monorepo root, shared with packages/db.
const appDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnv = path.join(appDir, "../../.env");
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

// Self-hosted showcase (santa-cloud): the browser polls this origin, and these tokens-only read
// endpoints are forwarded to the private apps/api. Intake, reveal and delivery are never forwarded;
// real values only come back through the server-side /api/viewer routes.
const READ_ENDPOINTS = [
  "/requests",
  "/events",
  "/tasks",
  "/stats",
  "/alerts",
  "/orgs",
  "/stock",
  "/transfers",
];
const proxyApi = process.env.API_URL?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    if (!proxyApi || process.env.VERCEL) return [];
    return READ_ENDPOINTS.map((source) => ({
      source,
      destination: `${proxyApi}${source}`,
    }));
  },
  // On Vercel the service root is apps/web. Trace workspace packages from the repo root.
  outputFileTracingRoot: path.join(appDir, "../.."),
  cacheComponents: true,
  // The dev badge sits on top of the slide cue word.
  devIndicators: false,
  transpilePackages: ["@repo/contract", "@repo/db"],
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
