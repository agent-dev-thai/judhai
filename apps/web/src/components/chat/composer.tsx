"use client";

import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

import { ROUND, useComposerTools } from "@/components/chat/composer-tools";
import { MAX_USER_MESSAGE_CHARS } from "@/lib/chat-transport";
import { cn } from "@/lib/utils";

export type ComposerLabels = {
  input: string;
  placeholder: string;
  /** Longer text from lg (the desktop home board). */
  placeholderWide?: string;
  send: string;
  stop: string;
};

const LG = "(min-width: 64rem)";
function subscribeWide(callback: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(LG);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
const isWide = () => typeof window.matchMedia === "function" && window.matchMedia(LG).matches;

/**
 * The ถามรัฐ chat composer: a white pill with attach, the text field, dictation and the green voice
 * button (`extra`). Send (or Stop while a reply is on its way) appears only when it can be used, so
 * the pill matches the kit when empty. Enter sends, Shift+Enter adds a line. From lg the pill is 64px
 * high, 780px wide at most, with the "Press Enter" line under it.
 */
export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy = false,
  labels,
  autoFocus = false,
  extra,
  bare = false,
  photos = false,
}: {
  value: string;
  onChange: (value: string) => void;
  /** `photo`: a document photo attached with "+" (only with `photos`), as a JPEG data URL. */
  onSubmit: (text: string, photo?: string) => void;
  onStop?: () => void;
  busy?: boolean;
  labels: ComposerLabels;
  autoFocus?: boolean;
  extra?: ReactNode;
  /** Only the pill: the caller (the app home) supplies the fade, padding and width, and the footer line is left out. */
  bare?: boolean;
  /** "+" attaches a photo of a document (C29). Without it, "+" only says it is not available. */
  photos?: boolean;
}) {
  const t = useTranslations("chat");
  const text = value.trim();
  const area = useRef<HTMLTextAreaElement>(null);
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const tools = useComposerTools({ value, onChange, photos });
  // A photo can go on its own: the default question is sent with it.
  const ready = text !== "" || tools.photo !== null;

  // Grows with the draft, up to a cap.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  function submit() {
    if (ready && !busy) {
      tools.stop();
      if (tools.photo) {
        onSubmit(text || t("photoQuestion"), tools.photo);
        tools.clearPhoto();
      } else {
        onSubmit(text);
      }
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Thai input methods compose with Enter; never send mid-composition.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div
      className={cn(
        "w-full",
        !bare && "bg-linear-to-b from-transparent to-background to-30% px-4 pt-[18px] pb-7 lg:bg-none lg:px-10 lg:pt-0 lg:pb-6",
      )}
    >
      <form
        className={cn("flex w-full flex-col gap-2.5", !bare && "mx-auto max-w-195")}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex min-h-[58px] items-end gap-1 rounded-[29px] border border-foreground/8 bg-card px-1.5 py-[5px] shadow-[0_0.375rem_1.5rem_color-mix(in_srgb,var(--foreground)_8%,transparent)] focus-within:ring-3 focus-within:ring-ring lg:min-h-16 lg:gap-1.5 lg:rounded-[32px] lg:px-2 lg:py-[7px] lg:shadow-[0_0.5rem_1.875rem_color-mix(in_srgb,var(--foreground)_8%,transparent)]">
          {tools.attach}
          {tools.thumb}
          <textarea
            ref={area}
            rows={1}
            aria-label={labels.input}
            placeholder={
              tools.photo ? t("photoPlaceholder") : wide && labels.placeholderWide ? labels.placeholderWide : labels.placeholder
            }
            value={value}
            maxLength={MAX_USER_MESSAGE_CHARS}
            autoFocus={autoFocus}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            className="max-h-[min(10rem,25dvh)] mb-px min-h-11 min-w-0 flex-1 resize-none self-end bg-transparent py-[9px] text-[17px] in-data-[text-size=large]:text-[18px] leading-normal text-foreground outline-none placeholder:text-muted-foreground lg:min-h-[46px] lg:py-[11px]"
          />
          {/* With a photo attached, send takes the mic's place (a phone has no room for both). */}
          {(!text && !tools.photo) || tools.active ? tools.dictate : null}
          {busy && onStop ? (
            <button
              type="button"
              aria-label={labels.stop}
              onClick={onStop}
              className={cn(ROUND, "border border-foreground/8")}
            >
              <SquareIcon aria-hidden className="size-5" />
            </button>
          ) : ready ? (
            <button
              type="submit"
              aria-label={labels.send}
              className={cn(ROUND, "bg-foreground text-background hover:bg-foreground/85")}
            >
              <ArrowUpIcon aria-hidden className="size-5" />
            </button>
          ) : (
            <button type="submit" aria-label={labels.send} disabled className="sr-only" />
          )}
          {extra}
        </div>
        {tools.notice}
        {bare ? null : (
          <p className="text-center text-[0.8125rem] leading-normal text-muted-foreground max-lg:hidden">
            {t("footerEnter")}
          </p>
        )}
      </form>
    </div>
  );
}
