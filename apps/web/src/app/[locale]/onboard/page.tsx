import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { OnboardFlow } from "@/components/onboard/onboard-flow";
import type { AppLocale } from "@/i18n/routing";

/** Onboarding and "My details": save a profile once so later forms can be filled in for the person. */
export default function OnboardPage({ params }: PageProps<"/[locale]/onboard">) {
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <OnboardFlow />;
}
