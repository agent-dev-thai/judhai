"use client";

import { useTranslations } from "next-intl";

import { NewChatIcon } from "@/components/site/icons";
import { GLASS } from "@/components/site/glass";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { NEW_CHAT_EVENT, newThread, saveThread } from "@/lib/thread-store";

/**
 * Starts a new conversation: the stored thread is replaced by an empty one, then the home page opens.
 * A round icon on a phone, a pill with its label from `lg` up.
 */
export function NewChatButton({ className }: { className?: string }) {
  const t = useTranslations("header");
  return (
    <Link
      href="/ask"
      onClick={() => {
        saveThread(newThread());
        // A chat that is already open keeps its messages in memory: tell it to start over.
        window.dispatchEvent(new Event(NEW_CHAT_EVENT));
      }}
      className={cn(
        GLASS,
        "flex size-12 shrink-0 items-center justify-center gap-2 rounded-full text-[0.9375rem] font-semibold text-foreground outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring lg:h-11 lg:w-auto lg:pr-4 lg:pl-3",
        className,
      )}
    >
      <NewChatIcon className="size-[22px] lg:size-[19px]" />
      <span className="max-lg:sr-only">{t("newChat")}</span>
    </Link>
  );
}
