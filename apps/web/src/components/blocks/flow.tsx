"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

import { useBlockActions } from "./context";
import type { BlockData } from "./types";

type Of<K extends BlockData["kind"]> = Extract<BlockData, { kind: K }>;

/** Design panel: 20px radius, 1px hairline, white, 16px padding, 10px gap. */
const PANEL = "flex min-w-0 flex-col gap-2.5 rounded-[20px] border border-foreground/[0.08] bg-card p-4 text-sm break-words text-card-foreground";
const RULE = "border-foreground/[0.08]";
/** Design pill: 46px high, 18px side padding, 15px / 600. Navy by default; PILL_LIGHT is the outlined one. */
const PILL =
  "h-auto min-h-[46px] gap-2 rounded-full border border-transparent bg-foreground px-[18px] py-2 text-[0.9375rem] font-semibold text-background whitespace-normal hover:bg-foreground/90 disabled:opacity-60";
const PILL_LIGHT =
  "border-foreground/[0.08] bg-card text-foreground hover:bg-muted dark:border-foreground/[0.08] dark:bg-card dark:hover:bg-muted";
const PILL_48 = "min-h-12";
/** Tinted note row (info / success / warning): 16px radius, 12/14 padding, 10px gap. */
const NOTE = "flex gap-2.5 rounded-2xl px-3.5 py-3 text-sm leading-normal break-words";

/** Design icon paths (24 grid, round caps), so the shapes match the sheets exactly. */
const P = {
  phone:
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  check: "M20 6L9 17l-5-5",
  chevron: "M9 6l6 6-6 6",
  upload: "M12 2v13M16 6l-4-4-4 4M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8",
  alert: "M12 7.5v5M12 16.2h.01",
  shield:
    "M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z",
  heart: "M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z",
  receipt: "M5 2.5v19l2.3-1.4 2.4 1.4 2.3-1.4 2.3 1.4 2.4-1.4 2.3 1.4v-19L16.7 4l-2.4-1.5L12 4 9.7 2.5 7.3 4z",
};

function Ico({
  size,
  sw = 2,
  className,
  children,
  d,
}: {
  size: number;
  sw?: number;
  className?: string;
  children?: ReactNode;
  d?: string;
}) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0", className)}
    >
      {d && <path d={d} />}
      {children}
    </svg>
  );
}

const Lock = ({ size }: { size: number }) => (
  <Ico size={size} className="text-primary">
    <rect x="4" y="11" width="16" height="10" rx="2.5" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </Ico>
);
const CircleAlert = ({ className }: { className?: string }) => (
  <Ico size={18} className={className}>
    <circle cx="12" cy="12" r="9.5" />
    <path d={P.alert} />
  </Ico>
);

/** Selection state shared by every "pick one and the chat continues" block. */
function usePick() {
  const actions = useBlockActions();
  const [picked, setPicked] = useState<string | null>(null);
  const locked = !actions.interactive || picked !== null;
  const pick = (key: string, text: string) => {
    if (locked) return;
    setPicked(key);
    actions.ask?.(text);
  };
  return { picked, locked, pick, interactive: actions.interactive };
}

function ChosenMark() {
  const t = useTranslations("blocks.flow");
  return <span className="sr-only">{t("chosen")}</span>;
}

function QuickReplies({ block }: { block: Of<"quick-replies"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <ul aria-label={t("quickRepliesLabel")} className="flex min-w-0 flex-wrap gap-2">
      {block.options.map((o) => (
        <li key={o} className="max-w-full">
          <Button
            variant="outline"
            disabled={locked}
            aria-pressed={picked === o}
            onClick={() => pick(o, o)}
            className={cn(
              "h-auto max-w-full rounded-full border-foreground/[0.08] bg-card px-3.5 py-[9px] text-sm leading-normal font-medium whitespace-normal text-foreground disabled:opacity-100 dark:border-foreground/[0.08] dark:bg-card",
              picked === o && "border-primary bg-accent text-accent-foreground dark:bg-accent",
              locked && picked !== o && "opacity-60",
            )}
          >
            {o}
            {picked === o && <ChosenMark />}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function ChoicePicker({ block }: { block: Of<"choice-picker"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <section aria-label={block.question} className={PANEL}>
      <h3 className="text-[0.9375rem] font-semibold">{block.question}</h3>
      {block.why && <p className="text-xs text-muted-foreground">{block.why}</p>}
      <ul aria-label={t("choiceLabel")} className="grid grid-cols-2 gap-2">
        {block.options.map((o) => (
          <li key={o} className="flex min-w-0">
            <Button
              variant="outline"
              disabled={locked}
              aria-pressed={picked === o}
              onClick={() => pick(o, o)}
              className={cn(
                "h-auto min-h-[52px] w-full rounded-[14px] border-foreground/[0.08] bg-background text-[1.0625rem] font-bold whitespace-normal text-foreground disabled:opacity-100 dark:border-foreground/[0.08] dark:bg-background",
                picked === o && "border-primary bg-primary text-primary-foreground dark:bg-primary",
                locked && picked !== o && "opacity-60",
              )}
            >
              {o}
              {picked === o && <ChosenMark />}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Booking({ block }: { block: Of<"booking"> }) {
  const t = useTranslations("blocks.flow");
  const actions = useBlockActions();
  // The sheet shows the second slot pre-selected.
  const [slot, setSlot] = useState<string | null>(block.slots[Math.min(1, block.slots.length - 1)] ?? null);
  const [sent, setSent] = useState(false);
  const locked = !actions.interactive || sent;
  return (
    <section aria-label={`${block.office} · ${block.dayLabel}`} className={PANEL}>
      <h3 className="text-[0.9375rem] font-semibold">
        {block.office} · {block.dayLabel}
      </h3>
      <ul aria-label={t("bookingSlots")} className="grid grid-cols-4 gap-1.5">
        {block.slots.map((s) => (
          <li key={s} className="flex min-w-0">
            <Button
              variant="outline"
              disabled={locked}
              aria-pressed={slot === s}
              onClick={() => setSlot(s)}
              className={cn(
                "h-10 w-full rounded-[10px] border-foreground/[0.08] bg-card px-1 text-sm font-semibold text-foreground disabled:opacity-100 dark:border-foreground/[0.08] dark:bg-card",
                slot === s && "border-primary bg-primary text-primary-foreground dark:bg-primary",
                locked && slot !== s && "opacity-60",
              )}
            >
              {s}
            </Button>
          </li>
        ))}
      </ul>
      {sent && slot ? (
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Ico size={16} sw={2.4} d={P.check} /> {t("bookingDone", { slot })}
        </p>
      ) : (
        <Button
          disabled={locked || !slot}
          onClick={() => {
            if (!slot) return;
            setSent(true);
            // The button's own words are the reply, so the thread shows what was chosen (server/booking.ts reads them).
            actions.ask?.(t("bookingConfirm", { slot }));
          }}
          className={PILL}
        >
          {slot ? t("bookingConfirm", { slot }) : t("bookingSlots")}
        </Button>
      )}
    </section>
  );
}

function DocumentCard({ block }: { block: Of<"document"> }) {
  const t = useTranslations("blocks.flow");
  const fmt = block.format ?? "PDF";
  return (
    <a
      href={block.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${t("documentOpen", { title: block.title })} (${t("documentOpensNew")})`}
      className="flex min-w-0 items-center gap-3 rounded-[20px] border border-foreground/[0.08] bg-card px-4 py-3.5 text-sm text-card-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className="box-border flex h-[52px] w-11 shrink-0 items-end justify-center rounded-lg bg-destructive-soft pb-1.5 text-[0.6875rem] font-bold text-destructive"
      >
        {fmt}
      </span>
      <span className="min-w-0 flex-1 leading-[1.45] break-words">
        <b className="font-bold">{block.title}</b>
        <br />
        <span className="text-muted-foreground">{block.meta}</span>
      </span>
      <Ico size={20} sw={1.9} d={P.upload} className="text-muted-foreground" />
    </a>
  );
}

function Handoff({ block }: { block: Of<"handoff"> }) {
  const t = useTranslations("blocks.flow");
  return (
    <section aria-label={block.title} className={PANEL}>
      <p className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
        <Lock size={14} />
        <span>
          <span className="font-semibold text-primary">{block.domain}</span> · {t("handoffOfficial")}
        </span>
      </p>
      <h3 className="text-[0.9375rem] font-semibold">{block.title}</h3>
      {block.subtitle && <p className="text-sm text-muted-foreground">{block.subtitle}</p>}
      {block.warning && (
        <p className={cn(NOTE, "bg-warning-soft text-warning")}>
          <CircleAlert className="mt-0.5" />
          <span>{block.warning}</span>
        </p>
      )}
      <a
        href={block.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${t("handoffGo", { domain: block.domain })} (${t("handoffOpensNew")})`}
        className={cn(buttonVariants(), PILL)}
      >
        {block.buttonLabel ?? t("handoffGo", { domain: block.domain })}
      </a>
      <p className="text-xs text-muted-foreground">{t("handoffNoSecrets")}</p>
    </section>
  );
}

function Hotline({ block }: { block: Of<"hotline"> }) {
  const t = useTranslations("blocks.flow");
  const tel = block.number.replace(/[^\d+*#]/g, "");
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-[20px] border border-foreground/[0.08] bg-card px-4 py-3.5 text-card-foreground">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
        <Ico size={19} sw={1.9} d={P.phone} />
      </span>
      <div className="min-w-0 flex-1 text-sm leading-[1.45] break-words text-muted-foreground">
        {block.intro && (
          <>
            {block.intro}
            <br />
          </>
        )}
        {block.name}
        <br />
        <span className="text-[0.9375rem] font-bold text-foreground">{block.number}</span>
      </div>
      <a
        href={`tel:${tel}`}
        aria-label={t("hotlineCallLabel", { name: block.name, number: block.number })}
        className="rounded-full bg-foreground px-4 py-[9px] text-[0.9375rem] font-semibold text-background outline-none hover:bg-foreground/90 focus-visible:ring-3 focus-visible:ring-ring"
      >
        {t("hotlineCall")}
      </a>
    </div>
  );
}

function Searching({ block }: { block: Of<"searching"> }) {
  const t = useTranslations("blocks.flow");
  const active = block.steps.findIndex((s) => !s.done);
  return (
    <div aria-live="polite" aria-busy={active >= 0} className="flex flex-col gap-2 text-sm">
      <p className="sr-only">{t("searching")}</p>
      <ol className="flex flex-col gap-2">
        {block.steps.map((s, i) => {
          const state = s.done ? "done" : i === active ? "active" : "waiting";
          return (
            <li key={`${i}-${s.label}`} className={cn("flex items-center gap-2.5", state === "done" ? "text-foreground" : "text-muted-foreground")}>
              {state === "done" ? (
                <span aria-hidden className="box-border flex size-[18px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Ico size={11} sw={3} d={P.check} />
                </span>
              ) : (
                <span
                  aria-hidden
                  data-slot="spinner"
                  className={cn(
                    "box-border size-[18px] shrink-0 rounded-full border-2 border-primary/20",
                    state === "active" && "animate-spin border-t-primary motion-reduce:animate-none",
                  )}
                />
              )}
              <span className="min-w-0 break-words">{s.label}</span>
              <span className="sr-only">
                {state === "done" ? t("stepDone") : state === "active" ? t("stepActive") : t("stepWaiting")}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Uncertain({ block }: { block: Of<"uncertain"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <div className="flex flex-col gap-2.5">
      <p role="note" className={cn(NOTE, "bg-info-soft text-foreground")}>
        <CircleAlert className="mt-0.5 text-info" />
        <span>
          <span className="sr-only">{t("uncertain")}: </span>
          {block.text}
        </span>
      </p>
      {block.actions && block.actions.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {block.actions.map((a, i) => {
            const primary = i === 0;
            if (a.href) {
              const external = /^https?:/.test(a.href);
              return (
                <li key={a.label}>
                  <a
                    href={a.href}
                    {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className={cn(buttonVariants({ variant: primary ? "default" : "outline" }), PILL, !primary && PILL_LIGHT)}
                  >
                    {a.href.startsWith("tel:") && <Ico size={16} d={P.phone} />}
                    {a.label}
                  </a>
                </li>
              );
            }
            return (
              <li key={a.label}>
                <Button
                  variant={primary ? "default" : "outline"}
                  disabled={locked || !a.ask}
                  aria-pressed={picked === a.label}
                  onClick={() => a.ask && pick(a.label, a.ask)}
                  className={cn(PILL, !primary && PILL_LIGHT)}
                >
                  {a.label}
                  {picked === a.label && <ChosenMark />}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Shows only the redacted text. `original` is for logging and is never rendered. */
function PrivacyGuard({ block }: { block: Of<"privacy-guard"> }) {
  const t = useTranslations("blocks.flow");
  const { inChat } = useBlockActions();
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {!inChat && (
        <p className="max-w-[80%] self-end rounded-3xl bg-muted px-[18px] py-3 text-[0.9375rem] leading-normal break-words">
          {block.text}
        </p>
      )}
      <p role="note" className={cn(NOTE, "bg-accent text-primary-hover")}>
        <Ico size={18} d={P.check} className="mt-0.5 text-primary" />
        <span>{block.notice ?? t("privacyNotice")}</span>
      </p>
    </div>
  );
}

function Offline({ block }: { block: Of<"offline"> }) {
  const t = useTranslations("blocks.flow");
  const { locked, pick } = usePick();
  const { retry } = useBlockActions();
  return (
    <section aria-label={t("offlineTitle")} className={cn(PANEL, "items-start")}>
      <h3 className="text-[0.9375rem] font-semibold">{t("offlineTitle")}</h3>
      <p className="text-sm text-muted-foreground">{block.text ?? t("offlineDefault")}</p>
      <Button variant="outline" disabled={!retry && locked} onClick={() => (retry ? retry() : pick("retry", "ลองอีกครั้ง"))} className={cn(PILL, PILL_LIGHT)}>
        {t("retry")}
      </Button>
    </section>
  );
}

function DocReader({ block }: { block: Of<"doc-reader"> }) {
  const t = useTranslations("blocks.flow");
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* Photo preview: the supplied image, else a drawn stand-in sheet. None in the chat, where the photo is in the reader's message. */}
      {block.photo === false ? null : block.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote user photo, sizes unknown
        <img
          src={block.imageUrl}
          alt=""
          className="box-border h-[9.375rem] w-[7.5rem] shrink-0 rotate-2 self-end rounded-2xl border border-foreground/[0.08] bg-card object-cover"
        />
      ) : (
      <div
        aria-hidden
        className="box-border flex h-[150px] w-[120px] shrink-0 rotate-2 flex-col gap-[7px] self-end rounded-2xl border border-foreground/[0.08] bg-card p-3.5"
      >
        <span className="h-1.5 w-2/5 rounded-[3px] bg-muted-foreground/60" />
        <span className="h-1 w-[90%] rounded-sm bg-foreground/[0.17]" />
        <span className="h-1 w-4/5 rounded-sm bg-foreground/[0.17]" />
        <span className="h-1 w-[85%] rounded-sm bg-foreground/[0.17]" />
        <span className="h-1 w-1/2 rounded-sm bg-foreground/[0.17]" />
        <span className="mt-auto h-2.5 w-3/5 rounded-[3px] bg-[#f3c14b]" />
      </div>
      )}
      <section aria-label={t("docReaderIs")} className={cn(PANEL, "gap-1")}>
        <p className="text-[0.8125rem] text-muted-foreground">{t("docReaderIs")}</p>
        <h3 className="font-heading text-[1.1875rem] leading-[1.35] font-bold">{block.question}</h3>
        <dl className="mt-1.5 min-w-0">
          {block.fields.map((f, i, all) => (
            <div key={f.label} className={cn("flex gap-3 py-[9px] text-sm", i < all.length - 1 && cn("border-b", RULE))}>
              <dt className="w-16 shrink-0 text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 font-semibold">{f.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {block.mock && <p className="text-xs text-muted-foreground">{t("mock")}</p>}
      <p className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
        <Ico size={13} className="text-muted-foreground">
          <rect x="4" y="11" width="16" height="10" rx="2.5" />
          <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
        </Ico>
        {t("docReaderPrivacy")}
      </p>
    </div>
  );
}

function Emergency({ block }: { block: Of<"emergency"> }) {
  const t = useTranslations("blocks.flow");
  return (
    <section role="alert" className="flex flex-col gap-2.5">
      <h3 className="text-base font-bold">{t("emergencyTitle")}</h3>
      <ul className="flex flex-col gap-2">
        {block.lines.map((l, i) => {
          const urgent = i < 2;
          return (
            <li key={l.number}>
              <a
                href={`tel:${l.number.replace(/[^\d+]/g, "")}`}
                aria-label={t("emergencyCall", { number: l.number, text: l.text })}
                className={cn(
                  "flex items-center gap-3 rounded-2xl px-3.5 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring",
                  urgent ? "bg-destructive text-primary-foreground" : "bg-card text-card-foreground",
                )}
              >
                <span className="font-heading min-w-16 text-[1.625rem] font-bold">{l.number}</span>
                <span className="min-w-0 flex-1 text-sm leading-[1.4]">{l.text}</span>
                <Ico size={20} d={P.phone} />
              </a>
            </li>
          );
        })}
      </ul>
      <p className="text-[0.8125rem] text-muted-foreground">{block.reassure ?? t("emergencyStay")}</p>
    </section>
  );
}

function NotEligible({ block }: { block: Of<"not-eligible"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <div className="flex flex-col gap-2.5">
      <section aria-label={block.title} className={PANEL}>
        <h3 className="font-heading text-[1.1875rem] font-bold">{block.title}</h3>
        <p className="text-sm leading-[1.55] text-muted-foreground">{block.reason}</p>
        {block.alternatives.length > 0 && (
          <>
            <p className={cn("border-t pt-2.5 text-sm font-bold", RULE)}>{t("alternatives")}</p>
            <ul className="flex flex-col gap-1.5 text-sm">
              {block.alternatives.map((a) => (
                <li key={a}>· {a}</li>
              ))}
            </ul>
          </>
        )}
      </section>
      {block.actions && block.actions.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {block.actions.map((a, i) => (
            <li key={a.label}>
              <Button
                variant={i === 0 ? "default" : "outline"}
                disabled={locked || !a.ask}
                aria-pressed={picked === a.label}
                onClick={() => a.ask && pick(a.label, a.ask)}
                className={cn(PILL, PILL_48, i > 0 && PILL_LIGHT)}
              >
                {(a.icon ?? (i > 0 ? "calendar" : undefined)) && <ActionIcon name={a.icon ?? "calendar"} />}
                {a.label}
                {picked === a.label && <ChosenMark />}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActionIcon({ name }: { name: "calendar" | "heart" | "card" }) {
  if (name === "heart") return <Ico size={16} d={P.heart} />;
  if (name === "card")
    return (
      <Ico size={16}>
        <rect x="2" y="5" width="20" height="14" rx="3" />
        <path d="M2 10h20" />
      </Ico>
    );
  return (
    <Ico size={16}>
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </Ico>
  );
}

/** Option icon from the block's icon field; falls back to position (id card, heart, receipt). */
function OptionIcon({ icon, i }: { icon?: "id-card" | "heart" | "receipt" | "home"; i: number }) {
  const kind = icon ?? (["id-card", "heart", "receipt"] as const)[i] ?? "receipt";
  if (kind === "home")
    return (
      <Ico size={19} sw={1.9}>
        <path d="M3 11l9-8 9 8M5 10v10h14V10" />
      </Ico>
    );
  if (kind === "id-card")
    return (
      <Ico size={19} sw={1.9}>
        <rect x="2" y="5" width="20" height="14" rx="3" />
        <circle cx="8" cy="11.5" r="2.2" />
        <path d="M5 16.5c.7-1.3 1.8-2 3-2s2.3.7 3 2M14 10h5M14 14h3" />
      </Ico>
    );
  if (kind === "heart") return <Ico size={19} sw={1.9} d={P.heart} />;
  return (
    <Ico size={19} sw={1.9} d={P.receipt}>
      <path d="M9 9h6M9 13h6" />
    </Ico>
  );
}

function ClarifyPick({ block }: { block: Of<"clarify-pick"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <section aria-label={block.question} className="flex flex-col gap-2.5">
      <h3 className="text-base">{block.question}</h3>
      <ul className="overflow-hidden rounded-[20px] border border-foreground/[0.08] bg-card">
        {block.options.map((o, i) => (
          <li key={o.label} className={cn("border-b last:border-b-0", RULE)}>
            <button
              type="button"
              disabled={locked}
              aria-pressed={picked === o.label}
              onClick={() => pick(o.label, o.label)}
              className={cn(
                "flex w-full items-center gap-3 px-3.5 py-3 text-left break-words outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none",
                picked === o.label && "bg-accent",
                locked && picked !== o.label && "opacity-60",
              )}
            >
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                <OptionIcon icon={o.icon} i={i} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-semibold">{o.label}</span>
                {o.hint && <span className="block text-[0.8125rem] text-muted-foreground">{o.hint}</span>}
              </span>
              {picked === o.label ? (
                <>
                  <Ico size={14} sw={2.2} d={P.check} className="text-primary" />
                  <ChosenMark />
                </>
              ) : (
                <Ico size={14} sw={2.2} d={P.chevron} className="text-muted-foreground" />
              )}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-[0.8125rem] text-muted-foreground">{t("clarifyOr")}</p>
    </section>
  );
}

function Consent({ block }: { block: Of<"consent"> }) {
  const t = useTranslations("blocks.flow");
  const { picked, locked, pick } = usePick();
  return (
    <section aria-label={t("consentTitle", { to: block.to })} className={cn(PANEL, "p-[18px]")}>
      <h3 className="flex items-center gap-2.5 text-base font-bold">
        <Ico size={22} d={P.shield} className="text-primary">
          <path d="M9 12l2 2 4-4" />
        </Ico>
        {t("consentTitle", { to: block.to })}
      </h3>
      <p className="text-sm text-muted-foreground">{t("consentPurpose", { purpose: block.purpose })}</p>
      <ul aria-label={t("consentFields")} className="rounded-[14px] bg-background px-3 py-1">
        {block.fields.map((f) => (
          <li key={f} className="flex items-center gap-2.5 py-2 text-sm">
            <Ico size={16} sw={2.4} d={P.check} className="text-primary" />
            {f}
          </li>
        ))}
      </ul>
      <p className="text-[0.8125rem] leading-normal text-muted-foreground">{block.note ?? t("consentNoteDefault")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={locked}
          aria-pressed={picked === "yes"}
          onClick={() => pick("yes", t("consentYes"))}
          className={cn(PILL, PILL_48, "bg-primary text-primary-foreground hover:bg-primary-hover")}
        >
          {t("consentYes")}
          {picked === "yes" && <ChosenMark />}
        </Button>
        <Button
          variant="outline"
          disabled={locked}
          aria-pressed={picked === "no"}
          onClick={() => pick("no", t("consentNo"))}
          className={cn(PILL, PILL_48, PILL_LIGHT)}
        >
          {t("consentNo")}
          {picked === "no" && <ChosenMark />}
        </Button>
      </div>
    </section>
  );
}

/** Stand-in phone drawing for a step without a screenshot. */
function PhoneMock() {
  return (
    <div
      aria-hidden
      className="box-border flex h-40 w-24 flex-col items-center gap-2 rounded-[18px] border-[5px] border-foreground bg-card px-2 py-3"
    >
      <span className="size-9 rounded-[10px] bg-info" />
      <span className="h-[5px] w-[70%] rounded-[3px] bg-foreground/[0.17]" />
      <span className="mt-auto h-[22px] w-full rounded-[11px] bg-primary shadow-[0_0_0_4px] shadow-primary/25" />
    </div>
  );
}

function VisualGuide({ block }: { block: Of<"visual-guide"> }) {
  const t = useTranslations("blocks.flow");
  const [i, setI] = useState(0);
  const total = block.steps.length;
  if (total === 0) return null;
  const step = block.steps[Math.min(i, total - 1)];
  return (
    <section
      aria-label={block.title ?? t("guideStep", { n: i + 1, total })}
      className="min-w-0 overflow-hidden rounded-[20px] border border-foreground/[0.08] bg-card text-card-foreground"
    >
      {block.title && <h3 className="px-4 pt-3.5 pb-3 text-[0.9375rem] font-semibold">{block.title}</h3>}
      <div className="flex h-[180px] items-center justify-center bg-info-soft">
        {step.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote guide screenshots, sizes unknown
          <img src={step.imageUrl} alt={step.text} className="h-full w-full object-contain" />
        ) : (
          <PhoneMock />
        )}
      </div>
      <div className="flex flex-col gap-2.5 px-4 py-3.5" aria-live="polite">
        <p className="text-[0.8125rem] text-muted-foreground">{t("guideStep", { n: i + 1, total })}</p>
        <p className="text-[0.9375rem] font-semibold break-words">{step.text}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span aria-hidden className="flex gap-1.5">
            {block.steps.map((_, k) => (
              <span key={k} className={cn("h-1.5 rounded-[3px]", k === i ? "w-[18px] bg-primary" : "w-1.5 bg-foreground/[0.17]")} />
            ))}
          </span>
          <span className="flex gap-2">
            {i > 0 && (
              <Button variant="outline" onClick={() => setI(i - 1)} className={cn(PILL, PILL_48, PILL_LIGHT)}>
                {t("guideBack")}
              </Button>
            )}
            <Button disabled={i >= total - 1} onClick={() => setI(i + 1)} className={cn(PILL, PILL_48)}>
              {t("guideNext")}
            </Button>
          </span>
        </div>
      </div>
    </section>
  );
}

function SafePayment({ block }: { block: Of<"safe-payment"> }) {
  const t = useTranslations("blocks.flow");
  return (
    <div className="flex flex-col gap-2.5">
      <section aria-label={block.title} className={PANEL}>
        <h3 className="text-[0.9375rem] font-bold">{block.title}</h3>
        <ul className="flex flex-col gap-1.5 text-sm">
          {block.channels.map((c) => (
            <li key={c}>· {c}</li>
          ))}
        </ul>
        {block.official && (
          <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
            <Lock size={14} />
            <span>
              <span className="font-semibold text-primary">{block.official.domain}</span> · {t("paymentOfficial")}
            </span>
          </p>
        )}
      </section>
      <p className={cn(NOTE, "bg-warning-soft text-warning")}>
        <CircleAlert className="mt-0.5" />
        <span>
          <span className="sr-only">{t("paymentWarningTitle")}: </span>
          {block.warning}
        </span>
      </p>
    </div>
  );
}

export function renderFlow(block: BlockData): ReactNode | null {
  switch (block.kind) {
    case "quick-replies":
      return <QuickReplies block={block} />;
    case "choice-picker":
      return <ChoicePicker block={block} />;
    case "booking":
      return <Booking block={block} />;
    case "document":
      return <DocumentCard block={block} />;
    case "handoff":
      return <Handoff block={block} />;
    case "hotline":
      return <Hotline block={block} />;
    case "searching":
      return <Searching block={block} />;
    case "uncertain":
      return <Uncertain block={block} />;
    case "privacy-guard":
      return <PrivacyGuard block={block} />;
    case "offline":
      return <Offline block={block} />;
    case "doc-reader":
      return <DocReader block={block} />;
    case "emergency":
      return <Emergency block={block} />;
    case "not-eligible":
      return <NotEligible block={block} />;
    case "clarify-pick":
      return <ClarifyPick block={block} />;
    case "consent":
      return <Consent block={block} />;
    case "visual-guide":
      return <VisualGuide block={block} />;
    case "safe-payment":
      return <SafePayment block={block} />;
    default:
      return null;
  }
}
