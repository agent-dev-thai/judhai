import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import type { AppLocale } from "@/i18n/routing";

import { AnswerComposition } from "./composition";

/** Development-only composition of one whole answer (design sheet C·0); not found in production builds. */
export default function AnswerPage({ params }: { params: Promise<{ locale: string }> }) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <AnswerComposition />;
}
