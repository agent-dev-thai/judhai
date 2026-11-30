import { InfoIcon, SearchXIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { AnswerText } from "@/components/parts/answer-text";
import { tone } from "@/components/parts/tags";
import { LocalDate } from "@/components/site/local-date";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import type { AnswerData } from "@/lib/chat-types";

/**
 * What surrounds an answer: the as-of line, the stale and translation
 * notices, or the not-found alert.
 */
export function AnswerMeta({
  data,
  district,
  hideAsOf = false,
}: {
  data: AnswerData;
  /** The sources chip row already says when the pages were checked. */
  hideAsOf?: boolean;
  /** Slug of the thread's district, if one is known. */
  district?: string;
}) {
  const t = useTranslations("answer");

  if (data.not_found) {
    return (
      <Alert>
        <SearchXIcon />
        <AlertTitle>{t("notFound")}</AlertTitle>
        <AlertDescription>
          <p>{t("notFoundBody")}</p>
          {data.related?.length ? (
            <div className="mt-2">
              <p className="font-medium text-foreground">{t("relatedTitle")}</p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
                {data.related.map((page) => (
                  <li key={page.url}>
                    <a href={page.url} target="_blank" rel="noreferrer" lang="th">
                      {page.title}
                    </a>{" "}
                    <span className="text-xs">({page.domain})</span>
                    <span className="sr-only"> {t("newTab")}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {district ? (
            <Link href={`/districts/${encodeURIComponent(district)}`}>
              {t("notFoundDistrictLink")}
            </Link>
          ) : (
            <Link href="/sources">{t("notFoundSourcesLink")}</Link>
          )}
        </AlertDescription>
      </Alert>
    );
  }

  const stale = data.citations.some((citation) => citation.is_stale);

  const showAsOf = !!data.as_of && !hideAsOf;
  if (!showAsOf && !stale && !data.translated) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        {showAsOf ? (
          <span>{t.rich("asOf", { date: () => <LocalDate value={data.as_of as string} /> })}</span>
        ) : null}
        {stale ? <Badge className={tone.warning}>{t("stale")}</Badge> : null}
      </div>
      {data.translated ? <p>{t("translated")}</p> : null}
    </div>
  );
}

/**
 * What the model says from its own knowledge. A labelled section: it never carries a citation, and it
 * is shown by part type, not found by reading the text. Links in the text are dropped.
 * The label is a small warning-tinted tag tied to this text, so the reader can tell it from the cited
 * part without guessing from position. With cited text below, the tag closes the section, between the
 * two; on its own it heads the whole answer (`labelFirst`).
 */
export function GeneralGuidance({ text, labelFirst = true }: { text: string; labelFirst?: boolean }) {
  const t = useTranslations("answer");
  const titleId = useId();
  const label = (
    <div className={`flex w-fit max-w-full flex-wrap items-center gap-x-1.5 rounded-lg px-2.5 py-0.5 text-sm ${tone.warning}`}>
      <InfoIcon className="size-4 shrink-0" aria-hidden />
      {/* h2, like the report and case card titles beside it in the thread. */}
      <h2 id={titleId} className="font-medium">
        {t("generalTitle")}
      </h2>
      <span aria-hidden>·</span>
      <span>{t("generalNote")}</span>
    </div>
  );
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      {labelFirst ? label : null}
      <AnswerText text={text} sources={[]} />
      {labelFirst ? null : label}
    </section>
  );
}

/** The closing caveat for guidance, set beside the sources chip (or alone when there is none). */
export function CheckWithAgency() {
  const t = useTranslations("answer");
  return <p className="flex min-h-8 items-center text-sm text-muted-foreground">{t("generalBody")}</p>;
}
