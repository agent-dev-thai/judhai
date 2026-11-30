"use client";

import {
  ArrowUpRightIcon,
  CircleAlertIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRemote } from "@/hooks/use-remote";
import { type DomainRow, getDomains } from "@/lib/api";

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 250;

/** Pages fetched with "Show more", for the search they belong to. */
type MoreRows = { key: string; rows: DomainRow[]; total: number };

/**
 * The registry behind "official sources only": every site in use, how many of
 * its pages are indexed, and why it is trusted. Rows come from `GET /domains`.
 * A failed search keeps the earlier rows on screen with a warning; a search the
 * user typed announces its result count once it settles.
 */
export function DomainTable() {
  const t = useTranslations("pages.sources");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  // True once the user has searched, so the first load is not announced.
  const [searched, setSearched] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const [more, setMore] = useState<MoreRows>();
  const [moreState, setMoreState] = useState<{
    key: string;
    failed: boolean;
  }>();

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Search as the user types, a moment after they stop.
  function onQuery(value: string) {
    setQuery(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSearch(value.trim());
      setSearched(true);
    }, SEARCH_DELAY_MS);
  }

  const loadFirst = useCallback(async () => {
    const page = await getDomains({
      q: search,
      offset: 0,
      limit: PAGE_SIZE,
      locale,
    });
    return { key: `${locale}\n${search}`, search, locale, page };
  }, [search, locale]);
  const list = useRemote(loadFirst, {
    isEmpty: (data) => data.page.total === 0,
  });

  const key = list.data?.key;
  const extra = more && more.key === key ? more : undefined;
  const rows = list.data
    ? [...list.data.page.items, ...(extra?.rows ?? [])]
    : [];
  const total = extra?.total ?? list.data?.page.total;
  const loadingMore = moreState?.key === key && !moreState?.failed;
  const moreFailed = moreState?.key === key && moreState?.failed;
  const settled = list.status === "success" || list.status === "empty";

  // Pages with the query the shown rows belong to, which differs from `search` after a failed search.
  async function loadMore() {
    if (!list.data || key === undefined) {
      return;
    }
    const { search: q, locale: rowsLocale } = list.data;
    setMoreState({ key, failed: false });
    try {
      const page = await getDomains({
        q,
        offset: rows.length,
        limit: PAGE_SIZE,
        locale: rowsLocale,
      });
      setMore({
        key,
        rows: [...(extra?.rows ?? []), ...page.items],
        total: page.total,
      });
      setMoreState(undefined);
    } catch {
      setMoreState({ key, failed: true });
    }
  }

  const announcement =
    searched && settled && total !== undefined ? t("results", { total }) : "";

  return (
    <section className="flex flex-col gap-4">
      <p className="text-muted-foreground">{t("intro")}</p>
      <Input
        type="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        aria-label={t("search")}
        placeholder={t("search")}
        className="h-auto min-h-12 max-w-md rounded-full bg-card px-5 text-base"
      />
      {/* Polite, and only for settled searches, so typing is not read out key by key. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {list.status === "error" ? (
        <Alert variant="destructive" className="rounded-[20px] border-foreground/8 p-3.5">
          {list.data ? <TriangleAlertIcon /> : <CircleAlertIcon />}
          <AlertDescription>
            {list.data ? t("staleWarning") : t("error")}
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" className="min-h-11 rounded-full" onClick={list.retry}>
              <RotateCcwIcon />
              {tc("retry")}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {list.status === "empty" ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : null}

      {rows.length > 0 ? (
        <Table
          scrollLabel={t("tableLabel")}
          containerClassName="rounded-[22px] border border-foreground/8 bg-card"
          aria-busy={list.status === "loading"}
        >
          <TableHeader>
            <TableRow>
              <TableHead>{t("colSite")}</TableHead>
              <TableHead>{t("colScope")}</TableHead>
              <TableHead className="text-right">{t("colPages")}</TableHead>
              <TableHead>{t("colTrust")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.domain}>
                <TableCell className="whitespace-normal">
                  <a
                    href={row.home_url ?? `https://${row.domain}/`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline underline-offset-4"
                  >
                    {row.name ?? row.domain}
                    <ArrowUpRightIcon className="size-4" aria-hidden />
                    <span className="sr-only">{t("newTab")}</span>
                  </a>
                  {row.name ? (
                    <div className="text-sm text-muted-foreground">
                      {row.domain}
                    </div>
                  ) : null}
                  {row.status === "flagged" ? (
                    <Badge variant="destructive" className="mt-1">
                      {t("flagged")}
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {t(
                      row.scope === "bangkok"
                        ? "scopeBangkok"
                        : "scopeNational",
                    )}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.pages_indexed.toLocaleString(locale)}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {row.trust.kind === "gov_suffix" ? (
                    t("trustSuffix")
                  ) : row.trust.evidence[0] ? (
                    <a
                      href={row.trust.evidence[0].url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
                      title={row.trust.evidence[0].quote}
                    >
                      {t("trustEvidence")}
                      <span className="sr-only">{t("newTab")}</span>
                    </a>
                  ) : (
                    t("trustPending")
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      {moreFailed ? (
        <Alert variant="destructive" className="rounded-[20px] border-foreground/8 p-3.5">
          <CircleAlertIcon />
          <AlertDescription>{t("moreError")}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => void loadMore()}
            >
              <RotateCcwIcon />
              {tc("retry")}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {rows.length > 0 && total !== undefined ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">
            {t("showing", { shown: rows.length, total })}
          </p>
          {/* Not while a new search loads: these rows are about to be replaced. */}
          {rows.length < total && !moreFailed && list.status !== "loading" ? (
            <Button
              variant="outline"
              className="min-h-11 rounded-full px-5"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {t("more")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
