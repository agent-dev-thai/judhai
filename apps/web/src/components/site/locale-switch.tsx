"use client";

import { useLocale, useTranslations } from "next-intl";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

/** Swaps the locale prefix and keeps the rest of the path. */
export function LocaleSwitch({ className }: { className?: string }) {
  const t = useTranslations("header");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  return (
    <ToggleGroup
      aria-label={t("language")}
      variant="outline"
      spacing={0}
      className={className}
      value={[locale]}
      onValueChange={(value) => {
        const next = routing.locales.find((item) => item === value[0]);
        if (next && next !== locale) {
          // Voice mode is Thai only: from /voice, English goes to the text chat.
          const path = next !== "th" && pathname === "/voice" ? "/ask" : `${pathname}${window.location.search}`;
          router.replace(path, { locale: next });
        }
      }}
    >
      {routing.locales.map((item) => (
        <ToggleGroupItem
          key={item}
          value={item}
          lang={item}
          className="min-h-11 min-w-11 whitespace-normal"
        >
          {t(`locales.${item}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
