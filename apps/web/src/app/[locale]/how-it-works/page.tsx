import { BanIcon, ClockIcon, FileTextIcon, FlaskConicalIcon, LockKeyholeIcon, ShieldCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { CoverageStat } from "@/components/site/coverage-stat";
import { PageCard, PageShell } from "@/components/site/page-title";
import { textLink } from "@/components/site/actions";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

const BLOCKS = [
  { key: "sources", Icon: FileTextIcon },
  { key: "asOf", Icon: ClockIcon },
  { key: "mock", Icon: FlaskConicalIcon },
  { key: "limits", Icon: BanIcon },
] as const;

const TRUST = [
  { key: "official", Icon: ShieldCheckIcon },
  { key: "noStorage", Icon: LockKeyholeIcon },
  { key: "notOfficial", Icon: FlaskConicalIcon },
] as const;

export default function HowItWorksPage({
  params,
}: PageProps<"/[locale]/how-it-works">) {
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  const t = useTranslations("pages.howItWorks");
  const th = useTranslations("home.trust");

  return (
    <PageShell title={t("title")}>
      {BLOCKS.map(({ key, Icon }) => (
        <PageCard key={key} id={`how-${key}`} title={t(`${key}.title`)}>
          <Icon aria-hidden className="order-first mb-1 size-10 rounded-[14px] bg-accent p-2.5 text-primary" />
          <p className="text-muted-foreground">{t(`${key}.body`)}</p>
        </PageCard>
      ))}

      <CoverageStat whenUnavailable="retry" />

      <section aria-labelledby="how-trust" className="flex flex-col gap-4 pt-2">
        <h2 id="how-trust" className="text-[1.5rem] leading-snug font-normal lg:text-[1.75rem]">
          {th("label")}
        </h2>
        {TRUST.map(({ key, Icon }) => (
          <PageCard key={key}>
            <Icon aria-hidden className="mb-1 size-10 rounded-[14px] bg-accent p-2.5 text-primary" />
            <h3 className="font-heading text-[1.125rem] leading-snug">{th(`${key}.title`)}</h3>
            <p className="text-muted-foreground">{th(`${key}.body`)}</p>
          </PageCard>
        ))}
        <div className="flex flex-wrap gap-x-6">
          <Link href="/privacy" className={textLink}>
            {th("privacyLink")}
          </Link>
        </div>
      </section>
    </PageShell>
  );
}
