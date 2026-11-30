"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

import { TextSizeIcon } from "@/components/site/icons";
import { cn } from "@/lib/utils";

const KEY = "bkk.text-size";
const EVENT = "bkk:text-size";

/** Runs before first paint (inline in <head>) so a saved large size does not flash. */
export const TEXT_SIZE_SCRIPT = `try{if(localStorage.getItem("${KEY}")==="large")document.documentElement.dataset.textSize="large"}catch(e){}`;

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

const isLarge = () => document.documentElement.dataset.textSize === "large";

/** The Aa button: switches the root font size between 100% and 125%, and remembers it in this browser. */
export function TextSizeToggle({ className }: { className?: string }) {
  const t = useTranslations("header");
  const large = useSyncExternalStore(subscribe, isLarge, () => false);

  function toggle() {
    const next = !isLarge();
    if (next) {
      document.documentElement.dataset.textSize = "large";
    } else {
      delete document.documentElement.dataset.textSize;
    }
    try {
      if (next) {
        window.localStorage.setItem(KEY, "large");
      } else {
        window.localStorage.removeItem(KEY);
      }
    } catch {
      // Storage blocked: the size still applies for this page view.
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <button
      type="button"
      aria-label={t("textSize")}
      aria-pressed={large}
      onClick={toggle}
      className={cn(
        "flex size-11 items-center justify-center rounded-full bg-transparent text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background",
        className,
      )}
    >
      <TextSizeIcon className="size-[21px]" />
    </button>
  );
}
