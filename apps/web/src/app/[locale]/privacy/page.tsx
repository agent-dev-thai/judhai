import { InfoIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { PageCard, PageShell } from "@/components/site/page-title";
import type { AppLocale } from "@/i18n/routing";

const ITEMS = [
  "noAccounts",
  "aiService",
  "voice",
  "photo",
  "map",
  "noStorage",
  "logs",
  "browser",
  "reader",
  "line",
  "guidance",
  "profile",
  "noPersonal",
  "mock",
] as const;

export default function PrivacyPage({ params }: PageProps<"/[locale]/privacy">) {
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  const t = useTranslations();

  return (
    <PageShell title={t("pages.privacy.title")}>
      <div
        role="note"
        className="flex items-start gap-3 rounded-[20px] bg-accent px-4 py-3.5 text-accent-foreground"
      >
        <InfoIcon aria-hidden className="mt-0.5 size-5 shrink-0" />
        <p>{t("common.disclaimer")}</p>
      </div>
      <PageCard className="gap-0 py-2 lg:py-3">
        <ul className="flex flex-col divide-y divide-foreground/8">
          {ITEMS.map((key) => (
            <li key={key} className="flex items-start gap-3 py-3.5">
              <span aria-hidden className="mt-[0.7rem] size-2 shrink-0 rounded-full bg-primary" />
              <span>{t(`pages.privacy.items.${key}`)}</span>
            </li>
          ))}
        </ul>
      </PageCard>
    </PageShell>
  );
}
