import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { use } from "react";

import { VoiceMode } from "@/components/voice/voice-mode";
import type { AppLocale } from "@/i18n/routing";

export async function generateMetadata({ params }: PageProps<"/[locale]/voice">): Promise<Metadata> {
  const { locale } = await params;
  if (locale !== "th") return {};
  const t = await getTranslations({ locale, namespace: "voice" });
  return { title: t("title") };
}

/**
 * Voice mode. Thai only for the demo: `/en/voice` is not found. Where voice cannot run (the fake
 * provider, no OpenAI key, no signing key) the screen itself sends the visitor to the chat.
 */
export default function VoicePage({ params }: PageProps<"/[locale]/voice">) {
  const { locale } = use(params);
  if (locale !== "th") {
    notFound();
  }
  setRequestLocale(locale as AppLocale);
  return <VoiceMode />;
}
