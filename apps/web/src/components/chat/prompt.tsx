"use client";

import { ArrowUpIcon, SquareIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useSyncExternalStore,
} from "react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import { MAX_USER_MESSAGE_CHARS } from "@/lib/chat-transport";

const LG = "(min-width: 64rem)";
function subscribeWide(callback: () => void) {
  if (typeof window.matchMedia !== "function") {
    return () => {};
  }
  const query = window.matchMedia(LG);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
function useWide(enabled: boolean) {
  return useSyncExternalStore(
    subscribeWide,
    () =>
      enabled &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(LG).matches,
    () => false,
  );
}

export type PromptLabels = {
  input: string;
  placeholder: string;
  send: string;
  stop: string;
};

/**
 * The ask box: `input-group` with a textarea. Enter sends, Shift+Enter adds a
 * line. While a reply is on its way the send button becomes Stop.
 */
export function Prompt({
  value,
  onChange,
  onSubmit,
  onStop,
  busy = false,
  labels,
  autoFocus = false,
  extra,
  leading,
  emptyExtra,
  dictate,
  dictating = false,
  notice,
  placeholderLg,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  onStop?: () => void;
  busy?: boolean;
  labels: PromptLabels;
  autoFocus?: boolean;
  /** Sits before Send inside the pill: the green voice button. */
  extra?: ReactNode;
  /** The home composer: sits at the start of the pill (attach). */
  leading?: ReactNode;
  /** The home composer: shown in place of Send while the draft is empty (dictate and the green voice button). */
  emptyExtra?: ReactNode;
  /** The mic: shown while the draft is empty, and while dictation is filling it. */
  dictate?: ReactNode;
  dictating?: boolean;
  /** One line under the pill (hints, mic messages). */
  notice?: ReactNode;
  /** A longer placeholder from `lg` (the desktop kit shows more words). */
  placeholderLg?: string;
}) {
  const wide = useWide(placeholderLg !== undefined);
  const text = value.trim();

  function submit() {
    if (text && !busy) {
      onSubmit(text);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Thai input methods compose with Enter; never send mid-composition.
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {/* The kit's floating pill: white, hairline border, soft shadow (58px high on a phone, 64px from lg).
          The empty box disables Send; has-disabled must not grey out or fade the whole field. */}
      <InputGroup className="min-h-[58px] items-end rounded-[29px] border-foreground/8 bg-card shadow-[0_0.375rem_1.5rem_color-mix(in_srgb,var(--foreground)_8%,transparent)] has-disabled:bg-card has-disabled:opacity-100 lg:min-h-16 lg:rounded-[32px] lg:shadow-[0_0.5rem_1.875rem_color-mix(in_srgb,var(--foreground)_8%,transparent)] dark:has-disabled:bg-input/30">
        {leading ? (
          <InputGroupAddon
            align="inline-start"
            className="self-end py-1.5 pl-1.5 has-[>button]:ml-0 lg:py-2 lg:pl-2"
          >
            {leading}
          </InputGroupAddon>
        ) : null}
        <InputGroupTextarea
          aria-label={labels.input}
          placeholder={
            wide && placeholderLg ? placeholderLg : labels.placeholder
          }
          value={value}
          maxLength={MAX_USER_MESSAGE_CHARS}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          className={cn(
            "max-h-[min(10rem,25dvh)] min-h-14 overflow-y-auto py-4 text-[1.0625rem] md:text-[1.0625rem] lg:min-h-16",
            leading ? "pr-1 pl-1 lg:pr-1.5 lg:pl-1.5" : "pl-5",
          )}
        />
        {/* Send sits inside the pill, bottom right, so it stays put as the draft grows. A dictation
            button would go before it in this addon. */}
        <InputGroupAddon
          align="inline-end"
          className={cn(
            "items-center gap-1 self-end py-1.5 pr-1.5 pl-1 has-[>button]:mr-0",
            emptyExtra &&
              "gap-1 py-[5px] lg:gap-1.5 lg:py-[7px] lg:pr-2",
          )}
        >
          {extra}
          {dictate && (!text || dictating) ? dictate : null}
          {emptyExtra && !text ? emptyExtra : null}
          {busy && onStop ? (
            <InputGroupButton
              type="button"
              size="icon-sm"
              variant="outline"
              className="size-11 rounded-full"
              aria-label={labels.stop}
              onClick={onStop}
            >
              <SquareIcon />
            </InputGroupButton>
          ) : emptyExtra && !text ? null : (
            <InputGroupButton
              type="submit"
              size="icon-sm"
              variant="default"
              // Grey while there is nothing to send, instead of a faded green.
              className={cn(
                "size-11 rounded-full has-[>svg]:p-0 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100",
                emptyExtra && "size-[46px]",
              )}
              aria-label={labels.send}
              disabled={!text || busy}
            >
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
      {notice ? <div className="mt-2.5">{notice}</div> : null}
    </form>
  );
}
