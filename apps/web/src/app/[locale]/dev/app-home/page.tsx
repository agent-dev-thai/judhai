import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { HomeScreen } from "@/components/site/home-ask";
import type { AppLocale } from "@/i18n/routing";

/** Development-only preview of the app home (the chat's empty state) with a dummy composer; not found in production builds. */
export default function AppHomeDevPage({
  params,
}: PageProps<"/[locale]/dev/app-home">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <HomeScreen />;
}
