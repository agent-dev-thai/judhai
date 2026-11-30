import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";

import en from "@/messages/en.json";
import basicsEn from "@/messages/blocks/basics.en.json";
import basicsTh from "@/messages/blocks/basics.th.json";
import flowEn from "@/messages/blocks/flow.en.json";
import flowTh from "@/messages/blocks/flow.th.json";
import placesEn from "@/messages/blocks/places.en.json";
import placesTh from "@/messages/blocks/places.th.json";
import landingEn from "@/messages/landing.en.json";
import landingTh from "@/messages/landing.th.json";
import th from "@/messages/th.json";

const thAll = { ...th, blocks: { basics: basicsTh, places: placesTh, flow: flowTh }, landing: landingTh };
const enAll = { ...en, blocks: { basics: basicsEn, places: placesEn, flow: flowEn }, landing: landingEn };

/** Renders inside the intl provider. It is a wrapper, so `rerender` keeps it. */
export function renderWithIntl(ui: ReactElement, locale: "th" | "en" = "th") {
  return render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "th" ? thAll : enAll}
        timeZone="Asia/Bangkok"
      >
        {children}
      </NextIntlClientProvider>
    ),
  });
}
