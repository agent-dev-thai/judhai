import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import type { AppLocale } from "@/i18n/routing";

import { VoiceLab } from "./voice-lab";

/** Development-only voice lab; not found in production builds. */
export default function VoiceLabPage({ params }: PageProps<"/[locale]/dev/voice-lab">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <VoiceLab />;
}
