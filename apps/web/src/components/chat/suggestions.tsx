"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const EXAMPLE_KEYS = [
  "national",
  "bangkok",
  "report",
  "status",
] as const;

/** Example prompts as chips (the Suggestion pattern). */
export function Suggestions({
  onSelect,
  disabled = false,
  items,
  className,
  chipClassName,
}: {
  onSelect: (text: string) => void;
  disabled?: boolean;
  /** Replaces the default examples (keys under `home`, e.g. "chips.id"). */
  items?: readonly string[];
  className?: string;
  chipClassName?: string;
}) {
  const t = useTranslations("home");

  return (
    <ul
      aria-label={t("examplesLabel")}
      className={cn(
        "-mx-4 flex w-[calc(100%+2rem)] max-w-none gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:w-auto lg:flex-wrap lg:justify-center lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {(items ?? EXAMPLE_KEYS.map((key) => `examples.${key}`)).map((key) => {
        const text = t(key as "examples.national");
        return (
          <li key={key} className="shrink-0 lg:shrink">
            <Button
              variant="outline"
              size="sm"
              className={cn(
                "h-auto min-h-11 max-w-full rounded-full px-4 whitespace-nowrap lg:whitespace-normal",
                chipClassName,
              )}
              disabled={disabled}
              onClick={() => onSelect(text)}
            >
              {text}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
