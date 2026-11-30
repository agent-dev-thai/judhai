import { notFound } from "next/navigation";
import * as rootParams from "next/root-params";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import { routing } from "./routing";

export default getRequestConfig(async ({ locale }) => {
  // Read the `[locale]` root segment unless the caller passed a locale.
  if (!locale) {
    const paramValue = await rootParams.locale();
    if (hasLocale(routing.locales, paramValue)) {
      locale = paramValue;
    } else {
      notFound();
    }
  }

  const base = (await import(`../messages/${locale}.json`)).default;
  const [basics, places, flow] = await Promise.all(
    (["basics", "places", "flow"] as const).map(
      async (group) => (await import(`../messages/blocks/${group}.${locale}.json`)).default,
    ),
  );
  const landing = (await import(`../messages/landing.${locale}.json`)).default;
  return { locale, messages: { ...base, blocks: { basics, places, flow }, landing } };
});
