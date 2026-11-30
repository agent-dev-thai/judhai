import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import type { AppLocale } from "@/i18n/routing";

import { Preview } from "./preview";

/** Development-only: the voice screen in a chosen state with fixed props (?state=speaking&w=390). Not found in production. */
export default function VoiceStatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ state?: string; w?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { locale } = use(params);
  const { state, w } = use(searchParams);
  setRequestLocale(locale as AppLocale);
  return <Preview state={state ?? "speaking"} width={Number(w) || undefined} />;
}
