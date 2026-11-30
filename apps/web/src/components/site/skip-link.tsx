import { useTranslations } from "next-intl";

/** The id the locale layout puts on `<main>`. */
export const MAIN_CONTENT_ID = "main-content";

/** The first focusable element on every page. Hidden until it has focus. */
export function SkipLink() {
  const t = useTranslations("header");

  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      className="sr-only rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none focus:not-sr-only focus:inline-flex focus:px-4 focus:min-h-11 focus:items-center focus:fixed focus:top-2 focus:left-2 focus:z-50 focus-visible:ring-3 focus-visible:ring-ring"
    >
      {t("skipToContent")}
    </a>
  );
}
