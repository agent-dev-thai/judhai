import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { LandingPage } from "@/components/landing/page-client";
import { LandingStyles } from "@/components/landing/styles";

export default function LandingRoute({ params }: PageProps<"/[locale]">) {
  const { locale } = use(params) as { locale: "th" | "en" };
  setRequestLocale(locale);
  return (
    <>
      <LandingStyles />
      <LandingPage />
    </>
  );
}
