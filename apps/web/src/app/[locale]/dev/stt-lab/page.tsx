import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import type { AppLocale } from "@/i18n/routing";

import { SttLab } from "./stt-lab";

/** Development-only speech-to-text comparison (Paxa vs OpenAI); not found in production builds. */
export default function SttLabPage({ params }: PageProps<"/[locale]/dev/stt-lab">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <SttLab />;
}
