import path from "node:path";

import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// One env file for the whole repo: the Python ingestion and this app read the same settings.
// On a host (for example Vercel) the file is absent and the variables are set there instead.
try {
  process.loadEnvFile(path.join(import.meta.dirname, "../../.env"));
} catch {
  // No root .env: rely on the process environment.
}

const nextConfig: NextConfig = {
  // e2e/fake-app.ts sets this to run a second dev server beside one already using `.next`.
  distDir: process.env.NEXT_DIST_DIR || undefined,
  // Self-contained server bundle for infra/Dockerfile.web. Vercel builds its own output.
  output: process.env.VERCEL ? undefined : "standalone",
  // `pg` uses Node APIs and must not be bundled.
  serverExternalPackages: ["pg"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Reads src/i18n/request.ts.
const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
