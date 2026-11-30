"use client";

/**
 * The voice screen as pure presentation (board 02 mobile, board 09 desktop of the ถามรัฐ kit): a floating
 * top bar, the conversation, one orb with the state said in words under it, and the type / mute / end
 * row. It holds no controller; `VoiceMode` feeds it the machine's state and `dispatch`.
 */
import { MicOffIcon, MinusIcon, PlusIcon, RotateCcwIcon, ShieldCheckIcon, XIcon, MicIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";

import { BlockActionsProvider, BlockView, type BlockData } from "@/components/blocks";
import { GLASS } from "@/components/site/glass";
import { BrandMark } from "@/components/site/icons";
import { MoreMenu } from "@/components/site/more-menu";
import { NewChatButton } from "@/components/site/new-chat-button";
import { ShareButton } from "@/components/site/share-button";
import { TextSizeToggle } from "@/components/site/text-size";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { messageText } from "@/lib/chat-transport";
import type { ChatMessage } from "@/lib/chat-types";
import { cn } from "@/lib/utils";

import { PermissionPicture } from "./permission-picture";
import { spokenPart } from "./voice-controller";
import { COUNTDOWN_MS, type VoiceEvent, type VoiceState } from "./voice-machine";
import { ReportConfirm, ReportSent } from "./voice-report";

export const MIN_SPEED = 0.7;
export const MAX_SPEED = 1.3;
export const SPEED_STEP = 0.1;

/** Quiet buttons under the conversation: at least 44 px tall, wrapping Thai labels. */
const SECONDARY = "h-auto min-h-11 whitespace-normal rounded-full px-4 text-base leading-snug";
/** The kit's white raised surface (type field, mute button). */
const RAISED =
  "border border-foreground/8 bg-card shadow-[0_0.375rem_1.5rem_color-mix(in_srgb,var(--foreground)_8%,transparent)] lg:shadow-[0_0.5rem_1.875rem_color-mix(in_srgb,var(--foreground)_8%,transparent)]";

/** The orb: a deep green ball with three slowly turning pools of light, all from the primary token. */
const ORB_GLOW = [
  "radial-gradient(circle at 30% 70%, var(--orb-light) 0%, transparent 42%)",
  "radial-gradient(circle at 70% 35%, var(--orb-mid) 0%, transparent 46%)",
  "radial-gradient(circle at 50% 50%, var(--primary), color-mix(in oklab, var(--primary) 60%, black))",
].join(", ");

const ORB_CSS = `
.voice-orb{--orb-light:#7fd3a8;--orb-mid:#1fa971;animation:voice-breath var(--breath,2.4s) ease-in-out infinite}
.voice-orb>span{animation:voice-spin var(--spin,7s) linear infinite}
.voice-line{animation:voice-fade .6s ease}
.voice-scroll{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 3rem),transparent);mask-image:linear-gradient(to bottom,#000 calc(100% - 3rem),transparent)}
@keyframes voice-breath{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
@keyframes voice-spin{to{transform:rotate(360deg)}}
@keyframes voice-fade{from{opacity:.35}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.voice-orb,.voice-orb>span,.voice-line{animation:none!important}}
body:has([data-voice-shell])>header{display:none}
`;

/** How the orb moves per state, from the kit: [breath, spin]. */
function orbTiming(phase: VoiceState["phase"]): [string, string] {
  if (phase === "listening") return ["1.2s", "7s"];
  if (phase === "thinking" || phase === "warming" || phase === "heard") return ["2.4s", "1.6s"];
  if (phase === "speaking") return ["0.9s", "5s"];
  return ["2.4s", "9s"];
}

/** What one message says, for earlier turns: its spoken lines, else its written text. */
function shownText(message: ChatMessage): string {
  const spoken = spokenPart(message);
  if (spoken?.lines.length) return spoken.lines.map((line) => line.text).join(" ");
  return messageText(message);
}

export function useStatus(state: VoiceState): string {
  const t = useTranslations("voice");
  switch (state.phase) {
    case "intro":
      return "";
    case "warming":
      return t("status.connecting");
    case "idle":
      switch (state.submit?.stage) {
        case "confirm":
          return t("status.confirm");
        case "sending":
          return t("status.sending");
        case "sent":
          return t("status.sent");
        case "failed":
          return t("submit.failed");
      }
      if (state.notice === "no_speech") return t("status.noSpeech");
      if (state.notice === "nothing_to_say") return t("status.nothingToSay");
      return t("status.idle");
    case "listening":
      return state.ready ? t("status.listening") : t("status.connecting");
    case "heard":
      return t("status.heard");
    case "thinking":
      return t("status.thinking");
    case "speaking":
      return t("status.speaking");
    case "error":
      return t(`errors.${state.error ?? "unavailable"}`);
  }
}

const BUBBLE = "box-content max-w-[80%] self-end rounded-3xl bg-muted px-[18px] py-3 text-[1.0625rem] leading-normal lg:text-[1.0625rem]";
const ANSWER = "text-[1.4375rem] leading-normal font-medium lg:text-[1.625rem]";

function Chip({ children, current }: { children: string; current?: boolean }) {
  return (
    <span aria-current={current ? "true" : undefined} className="inline-flex items-center gap-[5px] rounded-full bg-accent px-2.5 py-[5px] text-[0.8125rem] leading-normal font-semibold text-accent-foreground">
      <ShieldCheckIcon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
      {children}
    </span>
  );
}

export type VoiceViewProps = {
  state: VoiceState;
  earlier: ChatMessage[];
  /** Mic level 0..1 while listening. */
  level: number;
  speed: number;
  /** The reply's non-text blocks, drawn under the caption (the voice says only the plain text). */
  answerBlocks?: BlockData[];
  dispatch: (event: VoiceEvent) => void;
  onSpeed: (delta: number) => void;
  micRef?: RefObject<HTMLButtonElement | null>;
  rootRef?: RefObject<HTMLDivElement | null>;
};

export function VoiceView({ state, earlier, level, speed, answerBlocks = [], dispatch, onSpeed, micRef, rootRef }: VoiceViewProps) {
  const t = useTranslations("voice");
  const status = useStatus(state);
  const scrollRef = useRef<HTMLDivElement>(null);
  const metering = state.phase === "listening" && state.ready;

  // The report question and the live answer come into view, so "ส่ง" is never hidden under the controls.
  const { heard, current: currentLine, phase } = state;
  const submitStage = state.submit?.stage;
  useEffect(() => {
    const answering = phase === "heard" || phase === "thinking" || phase === "speaking";
    const reporting = phase === "idle" && (submitStage === "confirm" || submitStage === "sent");
    if (!answering && !reporting) return;
    const box = scrollRef.current;
    if (box && typeof box.scrollTo === "function") box.scrollTo({ top: box.scrollHeight });
  }, [heard, currentLine, phase, submitStage]);

  const speaking = state.phase === "thinking" || state.phase === "speaking";
  const lines = speaking ? state.lines.slice(0, state.current + 1) : state.phase === "heard" ? [] : state.lines;
  const showWritten = Boolean(state.answer?.written) && (state.notice === "nothing_to_say" || state.phase === "error");
  const canReplay = (state.phase === "idle" || state.phase === "error") && state.lines.length > 0;
  const muted = state.phase === "idle" || state.phase === "error";

  let micLabel = t("mic.start");
  if (state.phase === "listening") micLabel = state.ready ? t("mic.stop") : t("mic.cancel");
  else if (state.phase === "heard" || speaking) micLabel = t("mic.interrupt");

  const [breath, spin] = orbTiming(state.phase);
  const opening = lines.filter((line) => line.kind === "opening");
  const body = lines.filter((line) => line.kind === "body");
  const closing = lines.filter((line) => line.kind === "closing");

  return (
    <div
      ref={rootRef}
      data-chat-shell
      data-voice-shell
      className="relative flex min-h-0 flex-1 flex-col bg-background text-xl leading-[1.6] text-foreground"
    >
      <style>{ORB_CSS}</style>
      {/* The screen's one live region: state changes only, never the streamed answer. */}
      <p data-testid="voice-status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </p>

      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-21 items-start justify-between bg-linear-to-b from-background from-55% to-transparent px-4 pt-3.5 lg:static lg:h-19 lg:shrink-0 lg:items-center lg:bg-none lg:px-6 lg:pt-0">
        <div className="pointer-events-auto flex items-center gap-3.5">
          <NewChatButton />
          <Link
            href="/"
            className="font-heading flex h-11 items-center gap-2.5 rounded-md text-[1.3125rem] font-bold text-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring max-lg:hidden lg:-order-1"
          >
            <BrandMark className="h-[34px] w-auto shrink-0" />
            จัดให้
          </Link>
        </div>
        <h1 className="font-heading absolute inset-x-0 top-0 text-center text-[1.0625rem] leading-19 font-bold text-muted-foreground max-lg:sr-only">
          {t("title")}
        </h1>
        <div className="pointer-events-auto flex items-center gap-2.5">
          <ShareButton className="max-lg:hidden" />
          <div className={`${GLASS} flex h-12 items-center rounded-full px-0.5`}>
            <TextSizeToggle />
            <MoreMenu>
              <SpeedControl speed={speed} onSpeed={onSpeed} />
            </MoreMenu>
          </div>
        </div>
      </header>

      {state.phase === "intro" ? (
        <section
          aria-labelledby="voice-intro-title"
          className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-6 overflow-y-auto px-5 pt-24 pb-8 lg:px-10 lg:pt-4"
        >
          <h2 id="voice-intro-title" className="font-heading text-4xl font-bold">
            {t("intro.title")}
          </h2>
          <p className="font-medium">{t("intro.body")}</p>
          <ul className={cn("flex list-disc flex-col gap-3 rounded-3xl py-5 pr-5 pl-10", RAISED)}>
            <li>{t("intro.listen")}</li>
            <li>{t("intro.read")}</li>
            <li>{t("intro.store")}</li>
            <li>{t("intro.aiVoice")}</li>
          </ul>
          <Button
            className="h-auto min-h-14 w-full rounded-full px-8 text-2xl font-semibold sm:w-auto sm:self-start"
            onClick={() => dispatch({ type: "start" })}
          >
            <MicIcon aria-hidden className="size-6" />
            {t("intro.start")}
          </Button>
        </section>
      ) : (
        <>
          <div ref={scrollRef} className="voice-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-24 pb-14 lg:px-10 lg:pt-2 lg:pb-12">
            <div className="mx-auto flex w-full max-w-[720px] flex-col gap-[18px] lg:gap-5">
              {earlier.length > 0 ? (
                <section aria-labelledby="voice-earlier" className="contents">
                  <h2 id="voice-earlier" className="sr-only">
                    {t("earlier")}
                  </h2>
                  <ol className="contents">
                    {earlier.map((message) => {
                      const text = shownText(message);
                      if (!text) return null;
                      const user = message.role === "user";
                      return (
                        <li key={message.id} className={user ? BUBBLE : ANSWER}>
                          <span className="sr-only">{user ? t("you") : t("assistant")}: </span>
                          {text}
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ) : null}

              {state.heard ? (
                <div className="flex flex-col items-end">
                  <h2 className="sr-only">{t("you")}</h2>
                  <p className={BUBBLE}>{state.heard}</p>
                </div>
              ) : null}

              {state.phase === "heard" ? (
                <div className="flex flex-col items-end gap-3">
                  <Countdown label={t("countdown")} />
                  <Button variant="outline" className={SECONDARY} onClick={() => dispatch({ type: "redo" })}>
                    <RotateCcwIcon aria-hidden className="size-5" />
                    {t("redo")}
                  </Button>
                </div>
              ) : null}

              {lines.length > 0 || showWritten ? (
                <div className="flex flex-col gap-[18px] lg:gap-5">
                  <h2 className="sr-only">{t("assistant")}</h2>
                  <div data-testid="voice-captions" className="flex flex-col gap-[18px] lg:gap-5">
                    {opening.map((line, index) => (
                      <p key={`o${index}`} className="flex">
                        <Chip>{line.text}</Chip>
                      </p>
                    ))}
                    {body.length > 0 ? (
                      <p className={ANSWER}>
                        {body.map((line, index) => {
                          const at = lines.indexOf(line);
                          return (
                            <span
                              key={`${state.turn}-${index}`}
                              aria-current={speaking && at === state.current ? "true" : undefined}
                              className="voice-line"
                            >
                              {line.text}
                              {index < body.length - 1 ? " " : ""}
                            </span>
                          );
                        })}
                      </p>
                    ) : null}
                    {closing.map((line, index) => (
                      <p key={`c${index}`} className="flex flex-wrap gap-1.5">
                        <Chip current={speaking && lines.indexOf(line) === state.current}>{line.text}</Chip>
                      </p>
                    ))}
                  </div>
                  {showWritten ? <p className="text-[1.0625rem] whitespace-pre-wrap">{state.answer?.written}</p> : null}
                </div>
              ) : null}

              {answerBlocks.length > 0 ? (
                <BlockActionsProvider
                  value={{
                    interactive: state.phase === "idle",
                    ask: (text) => dispatch({ type: "choose", text }),
                    shareLocation: (input) =>
                      dispatch({ type: "choose", text: "district" in input ? input.district : "ใกล้ฉัน" }),
                  }}
                >
                  <div className="flex flex-col gap-3.5 text-base">
                    {answerBlocks.map((block, index) => (
                      <BlockView key={`${state.turn}-${index}`} block={block} />
                    ))}
                  </div>
                </BlockActionsProvider>
              ) : null}

              {state.phase === "idle" && state.answer?.draft && state.submit && state.submit.stage !== "declined" ? (
                state.submit.stage === "sent" ? (
                  <ReportSent report={state.submit.report} />
                ) : (
                  <ReportConfirm
                    draft={state.answer.draft}
                    sending={state.submit.stage === "sending"}
                    failed={state.submit.stage === "failed"}
                    onSend={() => dispatch({ type: "send_report" })}
                    onKeep={() => dispatch({ type: "keep_draft" })}
                  />
                )
              ) : state.phase === "idle" && state.answer?.report ? (
                <div className="flex flex-col gap-3">
                  {state.submit?.stage === "declined" ? <p>{t("submit.kept")}</p> : null}
                  <Link href="/ask" className={cn(buttonVariants({ variant: "default" }), SECONDARY, "self-start px-6")}>
                    {t("report")}
                  </Link>
                </div>
              ) : null}

              {state.phase === "idle" && state.answer?.choices.length ? (
                <div role="group" aria-label={t("choicesLabel")} className="flex flex-wrap gap-2">
                  {state.answer.choices.map((choice) => (
                    <Button key={choice} variant="outline" className={SECONDARY} onClick={() => dispatch({ type: "choose", text: choice })}>
                      {choice}
                    </Button>
                  ))}
                </div>
              ) : null}

              {state.phase === "error" ? (
                <div className={cn("flex flex-col gap-4 rounded-3xl p-5", RAISED)}>
                  <p className="text-[1.0625rem] font-medium">{status}</p>
                  {state.error === "permission" ? (
                    <>
                      <PermissionPicture label={t("errors.permissionPicture")} allow={t("errors.permissionAllow")} />
                      <p className="text-base text-muted-foreground">{t("errors.permissionHelp")}</p>
                    </>
                  ) : null}
                  {state.error === "unavailable" ? (
                    <Link href="/ask" className={cn(buttonVariants({ variant: "default" }), SECONDARY, "self-start px-6")}>
                      {t("errors.toChat")}
                    </Link>
                  ) : (
                    <Button className={cn(SECONDARY, "self-start px-6")} onClick={() => dispatch({ type: "mic" })}>
                      <RotateCcwIcon aria-hidden className="size-6" />
                      {t("errors.retry")}
                    </Button>
                  )}
                </div>
              ) : null}

              {muted ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className={SECONDARY} disabled={!canReplay} onClick={() => dispatch({ type: "replay" })}>
                    {t("replay")}
                  </Button>
                  <Link href="/ask" className={cn(buttonVariants({ variant: "outline" }), SECONDARY)}>
                    {t("full")}
                  </Link>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center pb-6 lg:px-10 lg:pb-7">
            <div className="flex flex-col items-center gap-3 lg:gap-[18px]">
              <div style={{ transform: `scale(${1 + level * 0.12})`, transition: "transform 80ms linear" }}>
                <button
                  type="button"
                  ref={micRef}
                  data-testid="voice-mic"
                  aria-label={micLabel}
                  className="voice-orb relative block size-28 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--primary)_75%,black)] p-0 outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-offset-2 lg:size-[132px]"
                  style={{ "--breath": breath, "--spin": spin } as React.CSSProperties}
                  onClick={() => dispatch({ type: "mic" })}
                >
                  <span aria-hidden className="absolute -inset-[30%] rounded-[45%]" style={{ background: ORB_GLOW }} />
                </button>
              </div>
              {/* The same words as the live region, for sighted users; hidden from screen readers to avoid a repeat. */}
              <p aria-hidden className="min-h-[1.375em] px-4 text-center text-[0.9375rem] leading-snug font-semibold text-muted-foreground lg:text-base">
                {state.phase === "speaking" ? (
                  <>
                    <span className="lg:hidden">{status}</span>
                    <span className="max-lg:hidden">{t("status.speakingWide")}</span>
                  </>
                ) : (
                  status
                )}
              </p>
            </div>
            {metering ? (
              <div
                role="meter"
                aria-label={t("meter")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(level * 100)}
                className="sr-only"
              />
            ) : null}

            <div className="flex w-full items-start gap-2.5 px-4 lg:mt-[18px] lg:max-w-[780px] lg:gap-3 lg:px-0">
              <Link
                href="/ask"
                className={cn(
                  RAISED,
                  "flex h-[58px] min-w-0 flex-1 items-center gap-1.5 rounded-full pr-4 pl-2 text-[1.0625rem] leading-normal text-muted-foreground lg:h-16 lg:pr-[18px] lg:pl-2.5",
                )}
              >
                <span className="flex size-10 shrink-0 items-center justify-center text-foreground lg:size-11">
                  <PlusIcon aria-hidden className="size-6" strokeWidth={1.9} />
                </span>
                <span className="truncate">{t("typeInstead")}</span>
              </Link>
              <div className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  aria-pressed={muted}
                  aria-label={muted ? t("unmute") : t("mute")}
                  className={cn(
                    RAISED,
                    "flex size-[58px] items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring lg:size-16",
                    muted ? "bg-foreground text-background" : "text-foreground",
                  )}
                  onClick={() => dispatch({ type: muted || state.phase === "warming" || state.phase === "listening" ? "mic" : "stop" })}
                >
                  <MicOffIcon aria-hidden className="size-6" strokeWidth={1.9} />
                </button>
                <span aria-hidden className="text-xs leading-normal text-muted-foreground">
                  {muted ? t("unmute") : t("mute")}
                </span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <Link
                  href="/ask"
                  aria-label={t("close")}
                  className="flex min-h-11 size-[58px] items-center justify-center rounded-full bg-foreground text-background lg:size-16"
                >
                  <XIcon aria-hidden className="size-6" strokeWidth={2.2} />
                </Link>
                <span aria-hidden className="text-xs leading-normal text-muted-foreground">
                  {t("end")}
                </span>
              </div>
            </div>
            <p className="mt-[18px] text-[0.8125rem] leading-normal text-muted-foreground max-lg:hidden">{t("note")}</p>
            <p className="sr-only">{t("aiVoice")}</p>
          </div>
        </>
      )}
    </div>
  );
}

/** The speaking speed, in the "more" menu: slower, the value, faster. Applies from the next line. */
function SpeedControl({ speed, onSpeed }: { speed: number; onSpeed: (delta: number) => void }) {
  const t = useTranslations("voice");
  return (
    <div role="group" aria-label={t("speedLabel")} className="flex items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground">{t("speedLabel")}</span>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="size-11 rounded-full"
          aria-label={t("slower")}
          disabled={speed <= MIN_SPEED}
          onClick={() => onSpeed(-SPEED_STEP)}
        >
          <MinusIcon aria-hidden className="size-5" />
        </Button>
        <span aria-live="polite" className="min-w-12 text-center text-base font-semibold tabular-nums">
          {t("speedValue", { value: String(speed) })}
        </span>
        <Button
          variant="outline"
          size="icon"
          className="size-11 rounded-full"
          aria-label={t("faster")}
          disabled={speed >= MAX_SPEED}
          onClick={() => onSpeed(SPEED_STEP)}
        >
          <PlusIcon aria-hidden className="size-5" />
        </Button>
      </div>
    </div>
  );
}

/** The 1.5 s before a heard question counts. Under reduced motion the bar is hidden; the words stay. */
function Countdown({ label }: { label: string }) {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setRunning(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground">{label}</p>
      <div aria-hidden className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-muted motion-reduce:hidden">
        <div
          data-testid="voice-countdown"
          className="h-full bg-primary ease-linear"
          style={{ width: running ? "0%" : "100%", transitionProperty: "width", transitionDuration: `${COUNTDOWN_MS}ms` }}
        />
      </div>
    </div>
  );
}
