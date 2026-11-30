import { useTranslations } from "next-intl";

import { HideOnLanding } from "@/components/landing/hide-on-landing";
import { BrandMark } from "@/components/site/icons";
import { GLASS } from "@/components/site/glass";
import { MoreMenu } from "@/components/site/more-menu";
import { NewChatButton } from "@/components/site/new-chat-button";
import { ShareButton } from "@/components/site/share-button";
import { SkipLink } from "@/components/site/skip-link";
import { TextSizeToggle } from "@/components/site/text-size";
import { Link } from "@/i18n/navigation";

/**
 * The ถามรัฐ floating header. Phone and tablet: a round new-chat button, the name centred, and a frosted
 * pill with Aa and more. From `lg`: the name and new-chat pill on the left, Share and the Aa/more pill
 * on the right. The links, language switch and demo status live behind "more".
 */
export function Header() {
  const t = useTranslations();

  return (
    <>
      <SkipLink />
      <HideOnLanding>
        <header className="relative z-10 shrink-0 bg-linear-to-b from-background from-55% to-transparent">
          <div className="relative mx-auto flex min-h-[84px] w-full items-start justify-between px-4 pt-3.5 lg:min-h-19 lg:items-center lg:px-6 lg:pt-0">
            <div className="flex items-center gap-3.5 lg:gap-3.5">
              <NewChatButton />
              <Link
                href="/"
                aria-label={`${t("common.productName")} – ${t("header.home")}`}
                className="font-heading max-lg:in-[body:has([data-chat-title])]:hidden absolute top-3.5 right-30 left-20 flex h-12 items-center justify-center gap-2.5 truncate rounded-md text-[1.0625rem] font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring lg:static lg:-order-1 lg:h-11 lg:justify-start lg:text-[1.3125rem]"
              >
                <BrandMark className="h-[34px] w-auto shrink-0 max-lg:hidden" />
                {t("common.productName")}
              </Link>
            </div>
            <div className="flex items-center gap-2.5">
              <ShareButton className="max-lg:hidden" />
              <div
                className={`${GLASS} flex h-12 items-center rounded-full px-0.5`}
              >
                <TextSizeToggle />
                <MoreMenu />
              </div>
            </div>
          </div>
        </header>
      </HideOnLanding>
    </>
  );
}
