import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { BlockGallery } from "@/components/blocks/gallery";
import type { AppLocale } from "@/i18n/routing";

/** Development-only gallery of every answer block; not found in production builds. */
export default function BlocksPage({ params }: PageProps<"/[locale]/dev/blocks">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return <BlockGallery />;
}
