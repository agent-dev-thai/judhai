import { useTranslations } from "next-intl";

import { primaryAction, secondaryAction } from "@/components/site/actions";
import { PageShell } from "@/components/site/page-title";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("pages.notFound");
  return (
    <PageShell title={t("title")}>
      <p className="text-muted-foreground">{t("body")}</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/ask" className={primaryAction}>
          {t("ask")}
        </Link>
        <Link href="/sources" className={secondaryAction}>
          {t("sources")}
        </Link>
        <Link href="/" className={secondaryAction}>
          {t("home")}
        </Link>
      </div>
    </PageShell>
  );
}
