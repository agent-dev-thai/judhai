"use client";

import { useTranslations } from "next-intl";
import Markdown from "react-markdown";

import { hostnameOf, isHttpUrl, langOf } from "@/lib/text";

/** A source the answer may cite. `id` is the number in the answer's `[n]` markers. */
export type CitedSource = { id?: string; url: string; title?: string };

/**
 * A citation is a real link: always visible, keyboard focusable, with a 44px target. The source
 * title is part of its accessible name, so it needs no hover to be understood. The visible chip is
 * inline text, so it never breaks up the sentence or makes the line taller; the target is an invisible
 * 44px box centred on it (`after:`). Neighbours such as `[1][2]` get a small gap.
 */
export function CitationLink({ source }: { source: CitedSource }) {
  const t = useTranslations("common");
  const label = source.id ? `[${source.id}]` : hostnameOf(source.url);
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer"
      className="relative z-10 mx-0.5 inline px-0.5 align-baseline text-sm font-medium text-primary underline underline-offset-4 after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']"
    >
      {label}
      <span className="sr-only">
        {" "}
        <span lang={source.title ? langOf(source.title) : undefined}>
          {source.title ?? hostnameOf(source.url)}
        </span>{" "}
        {t("opensInNewTab")}
      </span>
    </a>
  );
}

/** A link whose text is only a marker such as `1` or `[1]`. */
const MARKER_ONLY = /^[\s\d[\](),.]*$/;

/** The internal anchor a `[n]` marker is rewritten to. It names the source by number, never by URL. */
const CITE_PREFIX = "#cite-";

/**
 * Turns `[n]` into a link to source n. Skipped when the marker is already a Markdown link
 * `[1](url)`, a definition `[1]: url` or a reference `[1][name]`; `[1][2]` is two markers.
 */
function linkMarkers(text: string, sources: CitedSource[]): string {
  return text.replace(/\[(\d{1,2})\](?!\(|\[(?!\d{1,2}\]))/g, (marker, id: string, offset: number) => {
    const definition = text[offset + marker.length] === ":" && (offset === 0 || text[offset - 1] === "\n");
    const source = sources.find((item) => item.id === id);
    return source && !definition && isHttpUrl(source.url) ? `[\\[${id}\\]](${CITE_PREFIX}${id})` : marker;
  });
}

/**
 * Answer markdown. Raw HTML and images are dropped, and a link is kept only
 * when its URL is one of the answer's citations; any other link renders as
 * plain text.
 */
export function AnswerText({
  text,
  sources,
  streaming = false,
}: {
  text: string;
  sources: CitedSource[];
  streaming?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 text-[1.0625rem] leading-[1.55] [&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown
        skipHtml
        components={{
          img: () => null,
          a: ({ href, children }) => {
            // A rewritten `[n]` names its source by number, so two numbers on one page stay two links.
            const byNumber = href?.startsWith(CITE_PREFIX)
              ? sources.find((item) => item.id === href.slice(CITE_PREFIX.length))
              : undefined;
            const source =
              byNumber ??
              (href && isHttpUrl(href)
                ? sources.find((item) => item.url === href)
                : undefined);
            if (!source) {
              return <>{children}</>;
            }
            const label = typeof children === "string" ? children : null;
            const markerOnly =
              byNumber !== undefined ||
              (label !== null && (MARKER_ONLY.test(label) || label === href));
            return (
              <>
                {markerOnly ? null : <>{children} </>}
                <CitationLink source={source} />
              </>
            );
          },
        }}
      >
        {linkMarkers(text, sources)}
      </Markdown>
      {streaming ? (
        <span
          aria-hidden
          className="-mt-2 h-4 w-1.5 animate-pulse rounded-xs bg-muted-foreground motion-reduce:animate-none"
        />
      ) : null}
    </div>
  );
}
