import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { ChatDemo, type DemoCase } from "@/components/chat/chat-demo";
import type { AppLocale } from "@/i18n/routing";

/** Development-only chat boards: `?case=id-card|welfare|not-found|emergency|derived`, `&big=1` for large text. Not found in production builds. */
export default function ChatDemoPage({
  params,
  searchParams,
}: PageProps<"/[locale]/dev/chat">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  const query = use(searchParams);
  const cases: DemoCase[] = ["welfare", "not-found", "emergency", "derived"];
  const caseId: DemoCase = cases.find((item) => item === query.case) ?? "id-card";
  return <ChatDemo caseId={caseId} big={query.big === "1"} />;
}
