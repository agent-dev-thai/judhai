"use client";

import type { ComponentProps } from "react";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

type Href = ComponentProps<typeof Link>["href"];

/**
 * A locale-aware link that reports the current page with `aria-current`. The
 * style that goes with it is an underline, so the state never rests on color
 * alone. `usePathname` has the locale prefix removed, so `href` is the same
 * in every language. A link is current on its own route and on routes below it.
 */
export function NavLink({
  href,
  className,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & {
  href: Extract<Href, string>;
}) {
  const pathname = usePathname();
  const current =
    pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "aria-[current=page]:font-semibold aria-[current=page]:underline aria-[current=page]:underline-offset-4",
        className,
      )}
      {...props}
    />
  );
}
