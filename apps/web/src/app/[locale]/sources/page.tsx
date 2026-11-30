import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { CoverageStat } from "@/components/site/coverage-stat";
import { DomainTable } from "@/components/site/domain-table";
import { LastCrawl } from "@/components/site/last-crawl";
import { PageShell } from "@/components/site/page-title";
import type { AppLocale } from "@/i18n/routing";

export default function SourcesPage({ params }: PageProps<"/[locale]/sources">) {
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  const t = useTranslations("pages");

  return (
    <PageShell title={t("sources.title")}>
      <CoverageStat showLink={false} whenUnavailable="retry" />
      <div className="text-sm text-muted-foreground [&_p]:justify-start">
        <LastCrawl whenUnavailable="retry" />
      </div>
      <DomainTable />
    </PageShell>
  );
}
