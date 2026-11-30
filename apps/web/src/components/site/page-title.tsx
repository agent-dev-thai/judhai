import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** The kit's white card: radius 22px, a 1px foreground/8% edge, roomy padding. Used by every content page. */
export const pageCardClass =
  "rounded-[22px] bg-card py-0 ring-0 border border-foreground/8 p-5 [--card-spacing:--spacing(5)] gap-2 lg:rounded-3xl lg:p-6";

/** Shared frame for the content pages (privacy, sources, how it works, not found): the kit's display heading over a 720px column. */
export function PageShell({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-4 px-4 pt-5 pb-14 sm:px-5 lg:gap-5 lg:pt-10">
      <h1 className="font-heading text-[2rem] leading-[1.15] font-normal text-balance sm:text-[2.5rem] lg:text-[3rem]">
        {title}
      </h1>
      {children}
    </div>
  );
}

/** A named white card. Pass `title` for an h2 heading (the card is then a labelled region). */
export function PageCard({
  id,
  title,
  className,
  children,
}: {
  id?: string;
  title?: string;
  className?: string;
  children?: ReactNode;
}) {
  const body = (
    <>
      {title ? (
        <h2 id={id} className="text-[1.25rem] leading-snug font-normal text-balance lg:text-[1.375rem]">
          {title}
        </h2>
      ) : null}
      {children}
    </>
  );
  return title && id ? (
    <Card as="section" aria-labelledby={id} className={cn(pageCardClass, className)}>
      {body}
    </Card>
  ) : (
    <Card className={cn(pageCardClass, className)}>{body}</Card>
  );
}

/** A small accent chip, the kit's #E8F3EE label. */
export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}
