import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["th", "en"],
  defaultLocale: "th",
  // Every route sits under /th or /en; `/` redirects to /th.
  localePrefix: "always",
  // The choice lives in the URL only: no Accept-Language sniffing, no cookie.
  localeDetection: false,
  localeCookie: false,
});

export type AppLocale = (typeof routing.locales)[number];
