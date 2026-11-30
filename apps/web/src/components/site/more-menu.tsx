"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { DemoBadge } from "@/components/site/demo-badge";
import { MoreIcon } from "@/components/site/icons";
import { LocaleSwitch } from "@/components/site/locale-switch";
import { NavLink } from "@/components/site/nav-link";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { usePathname } from "@/i18n/navigation";
import { LINE_ADD_URL } from "@/lib/line-link";
import { cn } from "@/lib/utils";

const LINKS = [
  ["/sources", "sources"],
  ["/how-it-works", "howItWorks"],
  ["/privacy", "privacy"],
] as const;

/**
 * The "more" button. Holds what the floating header has no room for: Sources, How it works, Privacy,
 * the language switch and the demo status. It closes on any page or language change and on Escape.
 */
export function MoreMenu({ className, children }: { className?: string; children?: ReactNode }) {
  const t = useTranslations("header");
  const locale = useLocale();
  const pathname = usePathname();
  const here = `${locale}:${pathname}`;
  // Open only on the page and language it was opened on, so any navigation closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const folded = LINKS.find(
    ([href]) => pathname === href || pathname.startsWith(`${href}/`),
  );

  return (
    <Popover
      open={openOn === here}
      onOpenChange={(open) => setOpenOn(open ? here : null)}
    >
      <PopoverTrigger
        aria-label={t("more")}
        className={cn(
          "flex size-11 items-center justify-center rounded-full bg-transparent text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring",
          folded && "bg-muted",
          className,
        )}
      >
        <MoreIcon className="size-[22px]" />
        {folded ? (
          <span className="sr-only">
            {t("menuCurrent", { page: t(folded[1]) })}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(20rem,calc(100vw-2rem))] gap-3 rounded-[20px] p-3"
      >
        <nav aria-label={t("navLabel")} className="flex flex-col">
          {LINKS.map(([href, key]) => (
            <NavLink
              key={href}
              href={href}
              onClick={() => setOpenOn(null)}
              className="flex min-h-11 items-center rounded-xl px-3 text-base font-medium hover:bg-muted"
            >
              {t(key)}
            </NavLink>
          ))}
          <a
            href={LINE_ADD_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpenOn(null)}
            className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-base font-medium hover:bg-muted"
          >
            <span aria-hidden className="size-2 rounded-full bg-[#06C755]" />
            {t("line")}
          </a>
        </nav>
        {children ? <div className="border-t pt-3">{children}</div> : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="text-sm text-muted-foreground">{t("language")}</span>
          <LocaleSwitch />
        </div>
        <DemoBadge />
      </PopoverContent>
    </Popover>
  );
}
