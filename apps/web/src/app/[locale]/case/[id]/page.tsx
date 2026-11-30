import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { CaseStatusList } from "@/components/parts/case-status";
import { primaryAction, textLink } from "@/components/site/actions";
import { PageCard, PageShell } from "@/components/site/page-title";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { SAMPLE_CASE_IDS, getDemoCase } from "@/lib/demo-cases";
import { decodeParam } from "@/lib/text";

// Sample statuses move with today, so the page is rendered per request.
export const dynamic = "force-dynamic";

/** A sample case status, from the same registry the chat uses. */
export default function Page({ params }: PageProps<"/[locale]/case/[id]">) {
  const { locale, id } = use(params);
  setRequestLocale(locale as AppLocale);
  const lang = locale === "en" ? "en" : "th";
  const t = useTranslations("pages.case");
  const typed = decodeParam(id);
  const item = getDemoCase(typed, lang);

  if (!item) {
    const samples = SAMPLE_CASE_IDS.map((sample) => getDemoCase(sample, lang)).filter(
      (sample) => sample !== null,
    );
    return (
      <PageShell title={t("notFoundTitle")}>
        <p className="text-muted-foreground">
          {t("notFoundBody", { id: typed.slice(0, 32) })}
        </p>
        <PageCard id="samples" title={t("samples")}>
          <ul className="flex flex-col">
            {samples.map((sample) => (
              <li key={sample.case_id}>
                <Link href={`/case/${sample.case_id}`} className={textLink}>
                  {sample.case_id} · {sample.issue_label} ({sample.district.name})
                </Link>
              </li>
            ))}
          </ul>
        </PageCard>
        <div className="flex flex-wrap gap-2">
          <Link href="/ask?start=status" className={primaryAction}>
            {t("trackInChat")}
          </Link>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell title={t("title")}>
      <CaseStatusList cases={[item]} linkToCase={false} />
      <div className="flex flex-wrap gap-2">
        <Link href="/ask?start=status" className={primaryAction}>
          {t("trackInChat")}
        </Link>
      </div>
    </PageShell>
  );
}
