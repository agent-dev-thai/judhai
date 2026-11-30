/**
 * A path with a broken percent-escape (`%E0%A4%A`, `%ZZ`) makes Next's route matcher throw
 * before any page runs, which answered with a bare 400/500 error page. The proxy now sends it to
 * the localized not-found page. Runs against this checkout's server (global setup); the rendered
 * page is read in Chrome because the whole message catalog is serialized into every response,
 * so the raw HTML cannot show which page rendered.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import en from "@/messages/en.json";
import th from "@/messages/th.json";

import { type Chrome, evaluate, launchChrome, waitFor } from "./chrome";

const APP_URL = inject("fakeAppUrl");

let chrome: Chrome;

beforeAll(async () => {
  chrome = await launchChrome();
});

afterAll(async () => {
  await chrome?.close();
});

/** Status from the server, then the language and first heading the browser shows. */
async function visit(path: string) {
  const { status } = await fetch(`${APP_URL}${path}`, { redirect: "manual" });
  const page = await chrome.openPage();
  try {
    await page.send("Page.enable");
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip"); } catch {}`,
    });
    await page.send("Page.navigate", { url: `${APP_URL}${path}` });
    const rendered = await waitFor(
      () =>
        evaluate<{ lang: string; heading: string | null }>(
          page,
          // Read while the page may still be swapping documents: no element is assumed to exist yet.
          `({ lang: document.documentElement?.lang ?? "", heading: document.querySelector("main h1")?.textContent ?? null })`,
        ),
      (value) => value.heading !== null,
      `a heading on ${path}`,
    );
    return { status, ...rendered };
  } finally {
    page.close();
  }
}

describe("malformed percent-escapes in the path", () => {
  it.each([
    ["/th/report/%E0%A4%A", "th", th.pages.notFound.title],
    ["/th/case/%E0%A4%A", "th", th.pages.notFound.title],
    ["/th/districts/%ZZ", "th", th.pages.notFound.title],
    ["/th/sources/%E0%A4%A", "th", th.pages.notFound.title],
    ["/en/report/%E0%A4%A", "en", en.pages.notFound.title],
    ["/en/%E0%A4%A/more", "en", en.pages.notFound.title],
    // No locale prefix: the default locale's not-found page, not a redirect to another broken URL.
    ["/%E0%A4%A", "th", th.pages.notFound.title],
  ])("%s renders the localized not-found page with 404", async (path, lang, title) => {
    expect(await visit(path)).toEqual({ status: 404, lang, heading: title });
  });

  it("leaves valid escapes alone", async () => {
    // `%2D` is "-": the sample report renders as usual.
    const result = await visit("/th/report/R%2DBANGNA26");
    expect(result.status).toBe(200);
    expect(result.heading).not.toBe(th.pages.notFound.title);
  });

  it("leaves a validly encoded Thai path to its own route", async () => {
    // Multi-byte UTF-8 escapes decode cleanly, so the report route handles the id itself and shows
    // its own "no report with this number" page instead of the generic not-found page.
    const result = await visit(`/th/report/${encodeURIComponent("ร-ทดสอบ")}`);
    expect(result.status).toBe(200);
    expect(result.heading).toBeTruthy();
    expect(result.heading).not.toBe(th.pages.notFound.title);
  });
});
