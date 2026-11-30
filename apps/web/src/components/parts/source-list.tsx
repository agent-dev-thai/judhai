import { ArrowUpRightIcon, GlobeIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { tone } from "@/components/parts/tags";
import { LocalDate } from "@/components/site/local-date";
import { Badge } from "@/components/ui/badge";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import type { Citation, SourceUrlPart } from "@/lib/chat-types";
import { hostnameOf, isHttpUrl, langOf } from "@/lib/text";

/**
 * The Sources pattern: one line that opens into a link per source. Titles
 * come from the `source-url` parts; agency, domain, retrieval date and the
 * stale flag come from the matching `data-answer` citation when it has arrived.
 */
export function SourceList({
  sources,
  citations = [],
}: {
  sources: SourceUrlPart[];
  citations?: Citation[];
}) {
  const t = useTranslations();
  // One row per citation number, so `[1]` and `[3]` keep their own rows even when they share a page.
  const unique = sources.filter(
    (source, index, all) =>
      isHttpUrl(source.url) &&
      all.findIndex((other) => other.sourceId === source.sourceId) === index,
  );

  if (unique.length === 0) {
    return null;
  }

  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger className="min-h-11">
          <TraceLine>
            <TraceIcon>
              <GlobeIcon />
            </TraceIcon>
            <TraceTitle>
              {t("answer.sources", { count: unique.length })}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ol className="flex list-none flex-col p-0">
            {unique.map((source) => {
              const citation =
                citations.find((item) => item.source_id === source.sourceId) ??
                citations.find((item) => item.url === source.url);
              const title = source.title ?? citation?.title;
              const domain = citation?.domain ?? hostnameOf(source.url);

              return (
                <li key={source.sourceId}>
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <TraceLine className="flex-wrap gap-y-0.5 py-1">
                    <span className="font-medium text-foreground">[{source.sourceId}]</span>
                    <TraceTitle
                      lang={title ? langOf(title) : undefined}
                      className="text-foreground"
                    >
                      {title ?? domain}
                      <span className="sr-only">
                        {" "}
                        {t("common.opensInNewTab")}
                      </span>
                    </TraceTitle>
                    <TraceIcon>
                      <ArrowUpRightIcon />
                    </TraceIcon>
                    {/* Wraps instead of truncating, so the date at the end is never cut off. */}
                    <TraceDescription className="min-w-0 shrink basis-full wrap-break-word">
                      {/* No agency name yet: the API falls back to the domain, which is shown once. */}
                      {citation && citation.agency.name !== domain ? (
                        <>
                          <span lang={langOf(citation.agency.name)}>
                            {citation.agency.name}
                          </span>
                          {" · "}
                        </>
                      ) : null}
                      {domain}
                      {citation ? (
                        <>
                          {" · "}
                          {t.rich("answer.sourceRetrieved", {
                            date: () => <LocalDate value={citation.fetched_at} />,
                          })}
                        </>
                      ) : null}
                    </TraceDescription>
                    {citation?.is_stale ? (
                      <Badge className={tone.warning}>
                        {t("answer.stale")}
                      </Badge>
                    ) : null}
                  </TraceLine>
                </a>
                </li>
              );
            })}
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
