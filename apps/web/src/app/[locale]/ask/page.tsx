import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { Chat } from "@/components/chat/chat";
import type { AppLocale } from "@/i18n/routing";

/**
 * The chat page. The thread and composer centre their own 720px column (see ChatMessageList). From lg the shell is a row, so a 440px
 * right-hand panel (kit board c12: map and place details) can sit beside it; nothing fills it yet.
 */
export default function AskPage({ params }: PageProps<"/[locale]/ask">) {
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  const t = useTranslations("chat");

  return (
    <div data-chat-shell className="flex min-h-0 w-full flex-1">
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <h1 className="sr-only">{t("title")}</h1>
        <Chat />
      </div>
      {/* <aside data-chat-panel className="hidden w-110 shrink-0 border-l border-foreground/8 bg-card lg:flex lg:flex-col" /> */}
    </div>
  );
}
