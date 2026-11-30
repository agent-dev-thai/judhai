"use client";

import { useTranslations } from "next-intl";
import { useRef, useSyncExternalStore } from "react";

import { LastCrawl } from "@/components/site/last-crawl";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const ACCEPTED_KEY = "notice.accepted.v1";

// A tiny store over localStorage, so the dialog can be read with useSyncExternalStore
// (no effect, and nothing rendered on the server).
const listeners = new Set<() => void>();
let dismissedThisPageView = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isClosed(): boolean {
  if (dismissedThisPageView) {
    return true;
  }
  try {
    return window.localStorage.getItem(ACCEPTED_KEY) !== null;
  } catch {
    return false; // storage blocked: ask once per page view
  }
}

/** Closes the notice for this page view only; it returns on the next visit. */
function dismiss() {
  dismissedThisPageView = true;
  listeners.forEach((listener) => listener());
}

/** The explicit OK: closes it and remembers the acknowledgement in this browser. */
function accept() {
  try {
    window.localStorage.setItem(
      ACCEPTED_KEY,
      new Date().toISOString().slice(0, 10),
    );
  } catch {
    // Storage blocked: remembered for this page view only.
  }
  dismiss();
}

/**
 * Shown once, on the first visit: what the service is, where the chat is kept
 * and when the data was last collected. It replaces the footer, which took
 * space on every page. Only pressing OK records the acknowledgement in this
 * browser; Esc, an outside click and the privacy link just close it for this
 * page view, so it comes back on the next visit.
 */
export function WelcomeNotice() {
  const t = useTranslations("notice");
  const closed = useSyncExternalStore(subscribe, isClosed, () => true);
  // Focus starts on OK, the one action that acknowledges, rather than on the first link.
  const okRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open={!closed}
      onOpenChange={(open) => {
        if (!open) {
          dismiss();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Focus OK without scrolling: at the 150% text size the dialog scrolls, and a scrolling focus
        // would hide the title and the first notes before anyone has read them.
        initialFocus={() => {
          okRef.current?.focus({ preventScroll: true });
          return false;
        }}
        className="gap-5 rounded-[24px] p-6 ring-foreground/8 sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-heading text-[1.5rem] leading-snug font-normal">
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-base text-muted-foreground">
            {t("intro")}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2.5 rounded-[18px] bg-accent p-4 pl-9 text-sm text-accent-foreground [&>li]:list-disc [&>li]:text-foreground marker:text-primary">
          <li>{t("sources")}</li>
          <li>{t("chat")}</li>
          <li>{t("voice")}</li>
          <li>{t("map")}</li>
          <li>{t("demo")}</li>
        </ul>
        <div className="text-sm text-muted-foreground">
          <LastCrawl />
        </div>
        <DialogFooter className="m-0 border-0 bg-transparent p-0">
          <Link
            href="/privacy"
            onClick={dismiss}
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "min-h-11 rounded-full px-5",
            )}
          >
            {t("privacy")}
          </Link>
          <Button
            ref={okRef}
            className="min-h-11 rounded-full px-6"
            onClick={accept}
          >
            {t("ok")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
