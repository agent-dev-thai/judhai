"use client";

import { SquareIcon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { MicIcon, PlusIcon } from "@/components/site/icons";
import { useDictation } from "@/hooks/use-dictation";
import { photoDataUrl } from "@/lib/photo";
import { useVoiceAvailability } from "@/lib/voice/availability";
import { cn } from "@/lib/utils";

export const ROUND =
  "mb-px flex size-11 shrink-0 items-center justify-center rounded-full bg-transparent text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring lg:size-[46px]";

const HINT_MS = 5_000;

/**
 * Attach and dictate for the composer pill, plus the one-line message that goes under it. With `photos`,
 * attach takes or picks one photo of a document, made small in the browser and held in memory until it
 * is sent (`photo`, shown as `thumb`); without, it stays aria-disabled and says so when tapped. Dictate
 * turns speech into draft text (Thai, where voice runs); where it cannot run, tapping it says so instead
 * of doing nothing.
 */
export function useComposerTools({
  value,
  onChange,
  photos = false,
}: {
  value: string;
  onChange: (value: string) => void;
  photos?: boolean;
}) {
  const t = useTranslations("chat");
  const tv = useTranslations("voice.errors");
  const locale = useLocale();
  const thai = locale === "th";
  const availability = useVoiceAvailability(thai);
  const dictation = useDictation({ value, onChange, locale: thai ? "th" : "en" });
  const [hint, setHint] = useState<"attach" | "unavailable" | "photo" | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  const active = dictation.state === "starting" || dictation.state === "listening";

  const attach = (
    <>
      <button
        type="button"
        aria-label={t("attach")}
        aria-disabled={photos ? undefined : "true"}
        onClick={() => {
          dictation.stop();
          if (photos) {
            setHint(null);
            picker.current?.click();
          } else {
            setHint("attach");
          }
        }}
        className={ROUND}
      >
        <PlusIcon aria-hidden className="size-6" />
      </button>
      {photos ? (
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared at once, so picking the same photo again still fires.
            event.target.value = "";
            if (!file) return;
            photoDataUrl(file).then(setPhoto, () => setHint("photo"));
          }}
        />
      ) : null}
    </>
  );

  // The attached photo, small, with a remove button: it goes with the next send.
  const thumb = photo ? (
    <div className="relative mb-px size-11 shrink-0 self-end lg:size-[46px]">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL */}
      <img src={photo} alt={t("photoAttached")} className="size-full rounded-xl border border-foreground/8 object-cover" />
      <button
        type="button"
        aria-label={t("photoRemove")}
        onClick={() => setPhoto(null)}
        className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <XIcon aria-hidden className="size-3.5" />
      </button>
    </div>
  ) : null;

  const dictate = (
    <button
      type="button"
      aria-label={active ? t("dictateStop") : t("dictate")}
      aria-pressed={active}
      onClick={() => {
        setHint(null);
        if (!active && (!thai || availability?.available === false)) {
          setHint("unavailable");
          return;
        }
        dictation.toggle();
      }}
      className={cn(
        ROUND,
        active && "bg-card text-primary ring-2 ring-primary motion-safe:animate-pulse",
      )}
    >
      {active ? <SquareIcon aria-hidden className="size-4 fill-current" /> : <MicIcon aria-hidden className="size-[22px]" />}
    </button>
  );

  const message =
    hint === "attach"
      ? t("attachHint")
      : hint === "photo"
        ? t("photoError")
        : hint === "unavailable"
        ? t("dictateHint")
        : dictation.state === "error" && dictation.error
          ? tv(dictation.error === "network" ? "offline" : dictation.error)
          : null;

  const notice: ReactNode = (
    <>
      <span aria-live="polite" className="sr-only">
        {dictation.state === "listening" ? t("dictating") : ""}
      </span>
      {message ? (
        <p aria-live="polite" className="px-4 text-center text-[0.9375rem] leading-normal text-muted-foreground">
          {message}
        </p>
      ) : null}
    </>
  );

  return { attach, dictate, notice, active, stop: dictation.stop, photo, thumb, clearPhoto: () => setPhoto(null) };
}
