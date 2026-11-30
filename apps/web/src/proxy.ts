import { type NextRequest, NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import createMiddleware from "next-intl/middleware";

import { routing } from "./i18n/routing";

// Adds the locale prefix: `/` redirects to `/th`.
const intl = createMiddleware(routing);

/** False when the path holds a broken percent-escape such as `%E0%A4%A` or `%ZZ`. */
export function decodesCleanly(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return true;
  } catch {
    return false;
  }
}

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Next's route matcher throws on a broken escape before any page runs and answers with a bare
  // error page. Show the localized not-found page instead: `[...rest]` catches this path.
  if (!decodesCleanly(pathname)) {
    const first = pathname.split("/")[1];
    const locale = hasLocale(routing.locales, first) ? first : routing.defaultLocale;
    return NextResponse.rewrite(new URL(`/${locale}/not-found`, request.url));
  }
  return intl(request);
}

export const config = {
  // Everything except Next.js internals and files with an extension.
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
