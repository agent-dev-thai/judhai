import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { AgencyTag, MockTag, tone } from "@/components/parts/tags";
import { primaryAction, secondaryAction, textLink } from "@/components/site/actions";
import { PageCard, PageShell } from "@/components/site/page-title";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { demoRoutes, getDemoDistrict, sampleReports } from "@/lib/demo-cases";
import { decodeParam } from "@/lib/text";

/**
 * A district office: what this demo knows about it, what it does not, and ways back into the chat
 * for this district. No contact detail is shown until one has been checked.
 */
export default function Page({ params }: PageProps<"/[locale]/districts/[slug]">) {
  const { locale, slug } = use(params);
  setRequestLocale(locale as AppLocale);
  const lang = locale === "en" ? "en" : "th";
  const t = useTranslations("pages");
  const common = useTranslations("common");
  const typed = decodeParam(slug);
  const district = getDemoDistrict(typed, lang);

  if (!district) {
    return (
      <PageShell title={t("district.notFoundTitle")}>
        <p className="text-muted-foreground">
          {t("district.notFoundBody", { slug: typed.slice(0, 32) })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/ask" className={primaryAction}>
            {t("notFound.ask")}
          </Link>
        </div>
      </PageShell>
    );
  }

  const office = district.office.name;
  // The Thai office name finds the office on the map in either language.
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`สำนักงานเขต${district.name_th}`)}`;
  const samples = sampleReports(lang).filter((report) => report.district.slug === district.slug);
  const unchecked = (
    <Badge className={tone.warning}>{common("unverified")}</Badge>
  );

  return (
    <PageShell title={office}>
      <p className="text-lg text-muted-foreground">{t("district.intro", { office, district: district.name })}</p>

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/ask?start=ask&district=${encodeURIComponent(district.slug)}`}
          className={primaryAction}
        >
          {t("askDistrict")}
        </Link>
        <Link
          href={`/ask?start=report&district=${encodeURIComponent(district.slug)}`}
          className={secondaryAction}
        >
          {t("district.reportHere")}
        </Link>
      </div>

      <PageCard id="d-contact" title={t("district.contactTitle")}>
        <p className="text-muted-foreground">{t("district.contactBody")}</p>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 rounded-[16px] bg-accent/60 p-4">
          <dt>{t("district.address")}</dt>
          <dd>{unchecked}</dd>
          <dt>{t("district.phone")}</dt>
          <dd>{unchecked}</dd>
          <dt>{t("district.hours")}</dt>
          <dd>{unchecked}</dd>
        </dl>
        <a href={mapUrl} target="_blank" rel="noreferrer" className={textLink}>
          {t("district.map")}
          <span className="sr-only"> {common("opensInNewTab")}</span>
        </a>
      </PageCard>

      <PageCard id="d-routes" title={t("district.routesTitle")}>
        <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {t("district.routesBody")} <MockTag />
        </p>
        <ul className="flex flex-col divide-y divide-foreground/8">
          {demoRoutes(district.slug, lang).map((route) => (
            <li
              key={route.issue_type}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <span>{route.issue_label}</span>
              <AgencyTag agency={route.agency} />
            </li>
          ))}
        </ul>
      </PageCard>

      {samples.length > 0 ? (
        <PageCard id="d-samples" title={t("district.samplesTitle")}>
          <ul className="flex flex-col">
            {samples.map((report) => (
              <li key={report.report_id}>
                <Link href={`/report/${report.report_id}`} className={textLink}>
                  {report.report_id}
                </Link>
              </li>
            ))}
          </ul>
        </PageCard>
      ) : null}
    </PageShell>
  );
}
