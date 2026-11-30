import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": src } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: ["./src/test/setup.ts"],
          // next-intl imports `next/navigation` without an extension, which
          // Node's ESM resolver rejects; let Vite resolve it instead.
          server: { deps: { inline: ["next-intl"] } },
        },
      },
      {
        // Route handlers and server modules against Postgres (database bkk_test_web) with the fake provider.
        extends: true,
        test: {
          name: "server",
          environment: "node",
          include: ["tests/server/**/*.test.ts"],
          setupFiles: ["./tests/server/setup.ts"],
          fileParallelism: false,
          testTimeout: 20_000,
        },
      },
      {
        // Browser tests need the app running on APP_URL (default http://localhost:3000). Tests that
        // depend on server behavior use the fake-provider app that e2e/global-setup.ts starts.
        extends: true,
        test: {
          name: "e2e",
          environment: "node",
          include: ["e2e/**/*.test.ts"],
          globalSetup: ["./e2e/global-setup.ts"],
          // One file at a time: several headless pages measuring layout and playing audio at once, plus
          // two dev servers compiling, made timing-sensitive checks flaky.
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
