"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { AppHome } from "@/components/site/app-home";
import { ComposerVoice } from "@/components/chat/composer-voice";
import { Prompt } from "@/components/chat/prompt";
import { Suggestions } from "@/components/chat/suggestions";
import { useComposerTools } from "@/components/chat/composer-tools";
import { useRouter } from "@/i18n/navigation";
import { promptHandoffHash, setPendingPrompt } from "@/lib/thread-store";

/** Opens `/ask` and sends the text there. Never drops it: if this tab cannot store it, it travels in the URL fragment. */
function useOpenChat() {
  const router = useRouter();
  return (text: string) => {
    const stored = setPendingPrompt(text) === "saved";
    router.push(stored ? "/ask" : `/ask${promptHandoffHash(text)}`);
  };
}

/** The home screen's example chips (phone only: the desktop kit has none). */
export function HomeChips({ onSelect }: { onSelect: (text: string) => void }) {
  return (
    <Suggestions
      onSelect={onSelect}
      items={["chips.id", "chips.elderly", "chips.car"]}
      className="lg:hidden"
      chipClassName="h-10 min-h-10 border-foreground/8 px-3.5 text-[0.9375rem] font-medium"
    />
  );
}

/**
 * The kit's composer extras, to spread onto `Prompt`: attach inside the pill, dictate and the green voice
 * button while the draft is empty, and the longer placeholder from lg.
 */
export function useHomePromptProps(value: string, onChange: (value: string) => void) {
  const t = useTranslations("home");
  const tools = useComposerTools({ value, onChange });
  return {
    placeholderLg: t("askPlaceholderLong"),
    leading: tools.attach,
    dictate: tools.dictate,
    dictating: tools.active,
    notice: tools.notice,
    emptyExtra: <ComposerVoice />,
  };
}

/** AppHome with its own composer, for the standalone home and the dev page: sends through `/ask`. */
export function HomeScreen() {
  const t = useTranslations("home");
  const open = useOpenChat();
  const [value, setValue] = useState("");
  const extras = useHomePromptProps(value, setValue);

  return (
    <AppHome
      onAsk={open}
      chips={<HomeChips onSelect={open} />}
      composer={
        <Prompt
          value={value}
          onChange={setValue}
          onSubmit={open}
          labels={{
            input: t("askLabel"),
            placeholder: t("askPlaceholder"),
            send: t("send"),
            stop: t("send"),
          }}
          {...extras}
        />
      }
    />
  );
}
