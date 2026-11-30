import type { Metadata, Viewport } from "next";
import { Sarabun } from "next/font/google";
import Script from "next/script";
import localFont from "next/font/local";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Header } from "@/components/site/header";
import { MAIN_CONTENT_ID } from "@/components/site/skip-link";
import { TEXT_SIZE_SCRIPT } from "@/components/site/text-size";
import { WelcomeNotice } from "@/components/site/welcome-notice";
import { routing } from "@/i18n/routing";

import "../globals.css";

const sarabun = Sarabun({
  weight: ["400", "500", "600", "700"],
  subsets: ["thai", "latin"],
  display: "swap",
  variable: "--font-sans",
});

// Display face from the CI kit (docs/reference/ci). Two weights only: Regular for headings, Bold for the name.
const saoChingcha = localFont({
  src: [
    { path: "../fonts/SaoChingcha-Light.otf", weight: "300" },
    { path: "../fonts/SaoChingcha-Regular.otf", weight: "400" },
    { path: "../fonts/SaoChingcha-Bold.otf", weight: "700" },
  ],
  display: "swap",
  variable: "--font-heading",
});

// Android Chrome then shrinks the layout viewport when the on-screen keyboard opens, so the composer stays visible.
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("title"), description: t("description") };
}

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);

  return (
    // Browser extensions often add attributes to <html>; that must not raise a hydration error.
    <html lang={locale} className={`${sarabun.variable} ${saoChingcha.variable}`} suppressHydrationWarning>
      {/* The ask route marks its shell with data-chat-shell. While it is mounted the page is exactly one
          viewport tall and the message list is the only vertical scroller. Every other page keeps the
          normal document scroll. The body is not clipped: when the header, message list (at its minimum
          height) and composer cannot fit, as at 200% text or 400% zoom, the document scrolls instead of
          hiding the composer. The chat sits on the page background, with no frame. */}
      <body className="flex min-h-dvh flex-col antialiased has-[[data-chat-shell]]:h-dvh">
        {/* Applies the saved Aa text size before first paint. */}
        <Script id="text-size" strategy="beforeInteractive">
          {TEXT_SIZE_SCRIPT}
        </Script>
        <NextIntlClientProvider>
          <Header />
          {/* tabIndex -1 lets the skip link move focus here without adding a tab stop. */}
          <main
            id={MAIN_CONTENT_ID}
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col outline-none"
          >
            {children}
          </main>
          <WelcomeNotice />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
