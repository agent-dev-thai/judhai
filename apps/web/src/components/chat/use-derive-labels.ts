import { useLocale, useTranslations } from "next-intl";

import type { DeriveLabels } from "@/components/chat/derive-blocks";

/** The fixed copy `deriveNodes` needs, in the current language. `district` picks the not-found lookup link. */
export function useDeriveLabels(district?: string): DeriveLabels {
  const tc = useTranslations("chat");
  const ta = useTranslations("answer");
  const locale = useLocale();
  return {
    notFound: `${ta("notFound")} ${ta("notFoundBody")}`,
    lookup: district
      ? { label: ta("notFoundDistrictLink"), href: `/${locale}/districts/${encodeURIComponent(district)}` }
      : { label: ta("notFoundSourcesLink"), href: `/${locale}/sources` },
    callDistrict: tc("derived.callDistrict"),
    askOther: tc("derived.askOther"),
    askOtherText: tc("derived.askOtherText"),
    intentQuestion: tc("intentQuestion"),
    intentOptions: [tc("intentOptions.ask"), tc("intentOptions.report"), tc("intentOptions.status")],
  };
}
