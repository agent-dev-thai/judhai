"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

import { TextSizeIcon } from "@/components/site/icons";
import { cn } from "@/lib/utils";

const KEY = "bkk.text-size";
const EVENT = "bkk:text-size";

/** Runs before first paint (inline in <head>) so a saved large size does not flash. */
export const TEXT_SIZE_SCRIPT = `try{var v=localStorage.getItem("${KEY}");if(v==="large"||v==="xlarge"){var d=document.documentElement;d.dataset.textSize="large";if(v==="xlarge")d.dataset.textScale="xl"}}catch(e){}`;

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

type Level = 0 | 1 | 2; // 0 = normal, 1 = large (123.5%), 2 = extra large (150%)

const level = (): Level => {
  const d = document.documentElement.dataset;
  return d.textSize !== "large" ? 0 : d.textScale === "xl" ? 2 : 1;
};

/** The Aa button: cycles the root font size 100% -> 125% -> 150% -> 100%, and remembers it in this browser. */
export function TextSizeToggle({ className }: { className?: string }) {
  const t = useTranslations("header");
  const current = useSyncExternalStore(subscribe, level, () => 0 as Level);

  function toggle() {
    const next = ((level() + 1) % 3) as Level;
    const d = document.documentElement.dataset;
    if (next === 0) {
      delete d.textSize;
      delete d.textScale;
    } else {
      d.textSize = "large"; // existing `in-data-[text-size=large]` selectors keep working at both large steps
      if (next === 2) d.textScale = "xl";
      else delete d.textScale;
    }
    try {
      if (next === 0) {
        window.localStorage.removeItem(KEY);
      } else {
        window.localStorage.setItem(KEY, next === 2 ? "xlarge" : "large");
      }
    } catch {
      // Storage blocked: the size still applies for this page view.
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <button
      type="button"
      aria-label={`${t("textSize")} ${current + 1}/3`}
      data-level={current}
      onClick={toggle}
      className={cn(
        "flex size-11 items-center justify-center rounded-full bg-transparent text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring data-[level='1']:bg-foreground/10 data-[level='2']:bg-foreground data-[level='2']:text-background",
        className,
      )}
    >
      <TextSizeIcon className="size-[21px]" />
    </button>
  );
}
