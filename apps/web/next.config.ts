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

const nextConfig: NextConfig = {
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
