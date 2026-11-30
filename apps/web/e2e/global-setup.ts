/**
 * One fake-provider server for every e2e file that needs server behavior (see fake-app.ts).
 * Browser layout tests stub the chat API in the page and keep using `APP_URL`.
 */
import type { TestProject } from "vitest/node";

import { startFakeApp } from "./fake-app";

declare module "vitest" {
  export interface ProvidedContext {
    /** Base URL of this checkout's app, fake provider and empty index. */
    fakeAppUrl: string;
  }
}

/**
 * Routes the e2e files visit on the fake app. `next dev` compiles a route on its first request, which
 * can take many seconds under load and made the first visit in a test time out; one request each here
 * moves that cost before any test starts.
 */
const WARM_ROUTES = [
  "/th",
  "/en",
  "/th/ask",
  "/th/voice",
  "/th/how-it-works",
  "/th/report/R-BANGNA26",
  "/th/case/C-0000",
  "/th/districts/bangna",
  "/th/sources/x",
  "/th/report/%E0%A4%A",
  "/en/%E0%A4%A/more",
  "/%E0%A4%A",
];

async function warm(url: string) {
  for (const route of WARM_ROUTES) {
    try {
      const response = await fetch(`${url}${route}`, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
      await response.arrayBuffer();
    } catch {
      // A route that fails here fails again, with a clearer message, in its own test.
    }
  }
}

export default async function setup(project: TestProject) {
  const app = await startFakeApp();
  await warm(app.url);
  project.provide("fakeAppUrl", app.url);
  return () => app.stop();
}
