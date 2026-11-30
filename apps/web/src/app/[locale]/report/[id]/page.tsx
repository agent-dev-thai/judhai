import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { ReportSplit } from "@/components/parts/report-split";
import { primaryAction, secondaryAction, textLink } from "@/components/site/actions";
import { LocalDate } from "@/components/site/local-date";
import { PageCard, PageShell } from "@/components/site/page-title";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { getDemoDistrict, getDemoReport, sampleReports } from "@/lib/demo-cases";
import { decodeParam, langOf } from "@/lib/text";

// Sample statuses and dates move with today, so the page is rendered per request.
export const dynamic = "force-dynamic";

/** A sample report, rebuilt from its id by the same registry the chat uses. Nothing here was sent anywhere. */
export default function Page({ params }: PageProps<"/[locale]/report/[id]">) {
  const { locale, id } = use(params);
  setRequestLocale(locale as AppLocale);
  const lang = locale === "en" ? "en" : "th";
  const t = useTranslations("pages.report");
  const typed = decodeParam(id);
  const report = getDemoReport(typed, lang);

  if (!report) {
    return (
      <PageShell title={t("notFoundTitle")}>
        <p className="text-muted-foreground">
          {t("notFoundBody", { id: typed.slice(0, 32) })}
        </p>
        <PageCard id="samples" title={t("samples")}>
          <ul className="flex flex-col">
            {sampleReports(lang).map((sample) => (
              <li key={sample.report_id}>
                <Link
                  href={`/report/${sample.report_id}`}
                  className={textLink}
                >
                  {sample.report_id} · {sample.district.name}
                </Link>
              </li>
            ))}
          </ul>
        </PageCard>
        <div className="flex flex-wrap gap-2">
          <Link href="/ask?start=status" className={primaryAction}>
            {t("statusInChat")}
          </Link>
        </div>
      </PageShell>
    );
  }

  const office = getDemoDistrict(report.district.slug, lang)?.office;
  const draft = report.status === "draft";

  return (
    <PageShell title={t("title")}>
      <p className="text-muted-foreground">
        {t.rich("createdAt", {
          date: () => <LocalDate value={report.created_at} />,
        })}
      </p>
      {draft ? <p>{t("draftNote")}</p> : null}
      <ReportSplit report={report} readOnly />
      <div className="flex flex-wrap gap-2">
        {draft ? (
          <Link href="/ask?start=report" className={primaryAction}>
            {t("reportInChat")}
          </Link>
        ) : (
          <Link href="/ask?start=status" className={primaryAction}>
            {t("trackInChat")}
          </Link>
        )}
        {office ? (
          <Link
            href={`/districts/${encodeURIComponent(report.district.slug)}`}
            className={secondaryAction}
          >
            <span lang={langOf(office.name)}>
              {t("viewDistrict", { office: office.name })}
            </span>
          </Link>
        ) : null}
      </div>
    </PageShell>
  );
}
